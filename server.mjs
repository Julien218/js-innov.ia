import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { extname, join, normalize } from 'node:path';
import { auditSeo, SeoAuditError } from './server-seo-audit.mjs';
import { createCheckoutSession, getCheckoutSummary, handleStripeWebhook, shopStatus, ShopError } from './server-shop.mjs';
import { PRIVACY_CONSENT_TEXT, PRIVACY_NOTICE_VERSION, PRIVACY_POLICY_PATH, purposeForSource } from './privacy-consent.mjs';
import { MAX_FILES_PER_REQUEST, attachmentsMessage, createFileStore, readBuffer, safeFileName, signFileRef, sniffType, verifyFileRef } from './server-elynea-files.mjs';

const dist = join(process.cwd(), 'dist');
const port = Number.parseInt(process.env.PORT || '8080', 10);
const agentUrl = (process.env.JSINNOVIA_AGENT_URL || 'https://jsinnovia-agent-production.up.railway.app').replace(/\/$/, '');
const elyneaUrl = (process.env.ELYNEA_NOVA_URL || 'https://cockpit.jsinnovia.com/api/public/elynea/chat').trim();
const elyneaSubmitUrl = (process.env.ELYNEA_SUBMIT_URL || elyneaUrl.replace(/\/chat\/?$/, '/submit')).trim();
const elyneaSiteKey = process.env.ELYNEA_SITE_KEY || '';
const elyneaFiles = createFileStore({ secret: elyneaSiteKey });
if (elyneaFiles.kind === 'disk' && elyneaFiles.configured) {
  const purgeOld = () => elyneaFiles.purge().then((n) => n && console.log(`[elynea-files] ${n} fichier(s) supprimé(s) après la durée de conservation`)).catch(() => {});
  setTimeout(purgeOld, 60_000).unref();
  setInterval(purgeOld, 12 * 60 * 60 * 1000).unref();
}
const governanceConsentUrl = (process.env.GOVERNANCE_CONSENT_URL || elyneaUrl.replace(/\/api\/public\/elynea\/chat\/?$/, '/api/governance/public-consents')).trim();
const playerDownloadUrl = (process.env.PIXELIUM_PLAYER_DOWNLOAD_URL || 'https://olivier-signage-cockpit-production.up.railway.app/api/player-download/latest').trim();
const agentKey = process.env.AGENT_API_KEY || process.env.JSINNOVIA_AGENT_KEY || '';

const rateLimits = new Map();
const MAX_RATE_LIMIT_CLIENTS = 5_000;
const AGENT_TIMEOUT_MS = 20_000;
const LLM_LIMIT_PER_WINDOW = 10;
const LLM_WINDOW_MS = 10 * 60_000;
const LLM_MAX_PROMPT_CHARS = 8_000;
const publicReadTables = new Set(['Application', 'Automation', 'BlogPost', 'DynamicPage', 'Event', 'Innovation', 'MusicProduct', 'News', 'Showcase', 'Template']);
const publicWriteTables = new Set(['Contact', 'EventTicket', 'FormSubmission', 'Lead', 'LogoSubmission', 'ProjectRequest']);
const mime = {
  '.css': 'text/css; charset=utf-8', '.html': 'text/html; charset=utf-8', '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.map': 'application/json; charset=utf-8',
  '.mp4': 'video/mp4', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff': 'font/woff', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};

const json = (response, status, value) => {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(value));
};

const setSecurityHeaders = (response) => {
  response.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  response.setHeader('Permissions-Policy', 'camera=(), geolocation=(), microphone=(self)');
  response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('X-Frame-Options', 'DENY');
};

const isSensitiveProbePath = (pathname) => {
  const lower = pathname.toLowerCase();
  return /(^|\/)\.(env|git|svn|hg)(\/|$)/.test(lower)
    || lower.includes('/.vscode/')
    || lower.endsWith('/.ds_store')
    || lower === '/env'
    || lower === '/config.json'
    || lower === '/info.php'
    || lower === '/server-status'
    || lower.startsWith('/actuator/')
    || lower.startsWith('/telescope/')
    || lower.startsWith('/debug/')
    || lower.startsWith('/@vite/')
    || lower.startsWith('/___proxy_subdomain_')
    || lower === '/v2/_catalog';
};

const readRaw = async (request, limit = 1_000_000) => {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw new Error('payload-too-large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
};

const readJson = async (request) => {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 1_000_000) throw new Error('payload-too-large');
    chunks.push(chunk);
  }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
};

// Le proxy Railway ajoute l'adresse réelle en fin de X-Forwarded-For ; les premières
// entrées sont fournies par le client et ne doivent jamais servir d'identité.
const clientAddress = (request) => request.headers['x-forwarded-for']?.split(',').map((part) => part.trim()).filter(Boolean).at(-1)
  || request.socket?.remoteAddress
  || 'anonymous';

const allow = (request, bucket = 'platform', limit = 30, windowMs = 60_000) => {
  const key = `${bucket}:${clientAddress(request)}`;
  const now = Date.now();
  const current = rateLimits.get(key);
  if (!current || current.resetAt <= now) {
    if (rateLimits.size >= MAX_RATE_LIMIT_CLIENTS) {
      for (const [client, entry] of rateLimits) if (entry.resetAt <= now) rateLimits.delete(client);
      while (rateLimits.size >= MAX_RATE_LIMIT_CLIENTS) rateLimits.delete(rateLimits.keys().next().value);
    }
    rateLimits.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  current.count += 1;
  return current.count <= limit;
};

const agentFetch = async (path, options = {}) => fetch(`${agentUrl}${path}`, {
  ...options,
  signal: options.signal || AbortSignal.timeout(AGENT_TIMEOUT_MS),
  headers: { 'Content-Type': 'application/json', 'x-agent-key': agentKey, ...(options.headers || {}) },
});

const proxyAgent = async (request, response, path, suppliedBody) => {
  const body = suppliedBody ?? (['POST', 'PUT', 'PATCH'].includes(request.method) ? await readJson(request) : undefined);
  const upstream = await agentFetch(path, { method: request.method, body: body ? JSON.stringify(body) : undefined });
  const text = await upstream.text();
  response.writeHead(upstream.status, { 'Content-Type': upstream.headers.get('content-type') || 'application/json', 'Cache-Control': 'no-store' });
  response.end(text);
};

const withoutPrivacyProof = ({ privacyConsent: _privacyConsent, ...payload }) => payload;

// Ajoute les pièces jointes vérifiées (références signées par ce serveur) à l'historique transmis.
const withAttachments = (body) => {
  const messages = Array.isArray(body.messages) ? body.messages.slice(-10) : [];
  const refs = (Array.isArray(body.attachments) ? body.attachments.slice(0, MAX_FILES_PER_REQUEST) : [])
    .map((token) => verifyFileRef(token, elyneaSiteKey)).filter(Boolean);
  return refs.length ? [...messages.slice(-9), attachmentsMessage(refs)] : messages;
};

const recordPrivacyConsent = async (body, request) => {
  const consentGiven = body?.consentRgpd === true || body?.consent === true;
  if (!consentGiven) return null;
  if (!elyneaSiteKey || elyneaSiteKey.length < 32) throw new Error('privacy-registry-not-configured');

  const proof = body.privacyConsent || {};
  if (proof.text !== PRIVACY_CONSENT_TEXT || proof.version !== PRIVACY_NOTICE_VERSION || proof.policyPath !== PRIVACY_POLICY_PATH) {
    throw new Error('privacy-proof-invalid');
  }
  const contact = body.contact || body;
  const email = String(contact.email || '').trim().toLowerCase();
  if (!email) throw new Error('privacy-email-required');

  const upstream = await fetch(governanceConsentUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-elynea-site-key': elyneaSiteKey,
      'x-forwarded-for': clientAddress(request),
      'user-agent': request.headers['user-agent'] || '',
    },
    body: JSON.stringify({
      person_email: email,
      person_name: String(contact.name || [contact.firstName, contact.lastName].filter(Boolean).join(' ') || contact.nom || '').trim(),
      purpose: purposeForSource(body.source || (body.contact ? 'elynea_chatbot' : 'public_website')),
      consent_text: proof.text,
      text_version: proof.version,
      submission_id: String(proof.submissionId || ''),
      source: String(body.source || (body.contact ? 'elynea_chatbot' : 'public_website')),
    }),
    signal: AbortSignal.timeout(AGENT_TIMEOUT_MS),
  });
  const data = await upstream.json().catch(() => ({}));
  if (!upstream.ok || !data?.data?.id || !data?.data?.processing_activity_id) throw new Error('privacy-registry-write-failed');
  return data.data;
};

const INTERNAL_DETAILS = /(?:\brailway\b|\bsupabase\b|\bbase44\b|\bgithub\b|\bcomfyui\b|\bopenai\b|\bgrok\b|\bsora\b|\bclé(?:s)? api\b|\bapi key\b|\btoken(?:s)?\b|\bjeton(?:s)?\b|\bprompt(?:s)?(?: système)?\b|\bagent(?:s)? interne(?:s)?\b|\borchestration interne\b|\bmode(?:s)? de production\b|\bpipeline(?:s)? interne(?:s)?\b|\bdépôt(?:s)? (?:git|de code)\b|\brepositor(?:y|ies)\b|\bvariable(?:s)? d'environnement\b)/i;
const PREMATURE_HANDOFF = /(?:\b(?:je vais|je peux maintenant|nous allons|nous transmettons)\s+(?:donc\s+)?(?:transmettre|envoyer|créer|préparer)\b|\bje (?:transmets|prépare)\b|\b(?:demande|dossier|devis|e-?mail|rendez-vous)\b.{0,80}\b(?:a été|est|sera|va être|a bien été)\s+(?:bien\s+)?(?:transmis(?:e)?|envoyé(?:e)?|créé(?:e)?|confirmé(?:e)?|préparé(?:e)?|pris(?:e)? en (?:charge|compte)|compl[eè]t(?:e)?)\b|\b(?:demande|dossier)\b.{0,80}\b(?:pris(?:e)? en (?:charge|compte)|compl[eè]t(?:e)? et transmis(?:e)?)\b|\b(?:l['’]équipe|nous)\b.{0,60}\b(?:reviendra|recontactera|contactera)\b|\bvous (?:recevrez|serez recontacté(?:e)?)\b)/i;
const DECLINE_HANDOFF = /\b(?:non merci|pas maintenant|plus tard|je ne souhaite pas (?:transmettre|être recontacté)|ne transmettez pas)\b/i;

const latestUserMessage = (messages = []) => String([...messages].reverse().find(({ role }) => role === 'user')?.content || '');

const normalizeCommercialIntent = (value) => String(value || '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase();

const commercialFallback = (messages = []) => {
  const request = normalizeCommercialIntent(latestUserMessage(messages));
  if (DECLINE_HANDOFF.test(latestUserMessage(messages))) return "Bien compris. Aucune demande n’a été transmise. Vous pourrez reprendre la conversation plus tard si vous le souhaitez.";
  if (/\b(?:factur\w*|fatur\w*|e[- ]?factur\w*|peppol)\b/.test(request)) return "Oui. Pour un programme de facturation, la solution JS-Innov.IA à regarder en priorité est HainoFlow. Le périmètre actuellement confirmé couvre la gestion des clients, devis, factures, documents/archivage et le suivi des envois. Vous facturez en tant qu’indépendant, société ou ASBL ?";
  if (/site|seo|referencement/.test(request)) return "Nous pouvons vous accompagner pour créer un site ou améliorer l’existant, avec une attention particulière portée à l’image, aux conversions et au référencement. Souhaitez-vous créer un nouveau site ou optimiser celui que vous avez déjà ?";
  if (/automat|tache|workflow|processus/.test(request)) return "Nous pouvons identifier et automatiser les tâches répétitives afin de vous faire gagner du temps. Quelle opération vous prend aujourd’hui le plus de temps ?";
  if (/assistant|chatbot|agent ia|intelligence artificielle/.test(request)) return "Nous pouvons concevoir un assistant adapté à votre activité pour informer, qualifier les demandes ou faciliter le suivi client. Votre priorité concerne-t-elle l’accueil, la vente ou le support ?";
  return "Merci pour votre message. Je peux vous orienter vers la solution JS-Innov.IA la plus adaptée : quel résultat souhaitez-vous obtenir en priorité pour votre entreprise ?";
};

const safeCommercialMessage = (value, messages, qualification = {}) => {
  const answer = String(value || '').trim().slice(0, 4000);
  if (DECLINE_HANDOFF.test(latestUserMessage(messages))) return commercialFallback(messages);
  if (!answer || INTERNAL_DETAILS.test(answer)) return commercialFallback(messages);
  if (PREMATURE_HANDOFF.test(answer)) {
    return qualification.can_submit
      ? "Votre demande n’est pas encore transmise. Remplissez le formulaire sécurisé ci-dessous : seule une référence Cockpit affichée après l’envoi confirmera sa prise en charge."
      : "Votre demande n’est pas encore transmise. Je peux continuer à préciser votre besoin avant d’afficher le formulaire sécurisé.";
  }
  return answer;
};

const sanitizeRealtimePageContext = (value = {}) => ({
  path: String(value.path || '/').slice(0, 180),
  pageTitle: String(value.pageTitle || '').slice(0, 180),
  recentPaths: Array.isArray(value.recentPaths)
    ? value.recentPaths.map((item) => String(item || '').slice(0, 180)).filter(Boolean).slice(-8)
    : [],
  visitSeconds: Math.max(0, Math.min(7200, Number(value.visitSeconds) || 0)),
});

const serveStaticFile = (request, response, filePath) => {
  const size = statSync(filePath).size;
  const contentType = mime[extname(filePath).toLowerCase()] || 'application/octet-stream';
  const cacheControl = filePath.endsWith('.html') ? 'no-cache' : 'public, max-age=31536000, immutable';
  const range = request.headers.range;

  response.setHeader('Accept-Ranges', 'bytes');
  response.setHeader('Cache-Control', cacheControl);
  response.setHeader('Content-Type', contentType);

  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (!match || (!match[1] && !match[2])) {
      response.writeHead(416, { 'Content-Range': `bytes */${size}` });
      return response.end();
    }

    const suffixLength = match[1] ? null : Number.parseInt(match[2], 10);
    const start = suffixLength === null ? Number.parseInt(match[1], 10) : Math.max(size - suffixLength, 0);
    const requestedEnd = match[2] && suffixLength === null ? Number.parseInt(match[2], 10) : size - 1;
    const end = Math.min(requestedEnd, size - 1);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || start >= size) {
      response.writeHead(416, { 'Content-Range': `bytes */${size}` });
      return response.end();
    }

    response.writeHead(206, {
      'Content-Length': end - start + 1,
      'Content-Range': `bytes ${start}-${end}/${size}`,
    });
    if (request.method === 'HEAD') return response.end();
    return createReadStream(filePath, { start, end }).pipe(response);
  }

  response.writeHead(200, { 'Content-Length': size });
  if (request.method === 'HEAD') return response.end();
  return createReadStream(filePath).pipe(response);
};

createServer(async (request, response) => {
  setSecurityHeaders(response);
  if (String(request.headers.host || '').toLowerCase().split(':')[0] === 'www.jsinnovia.com') {
    response.writeHead(308, { Location: 'https://jsinnovia.com' + request.url });
    return response.end();
  }
  let pathname;
  try { pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname); }
  catch { return json(response, 400, { error: 'URL invalide' }); }

  if (isSensitiveProbePath(pathname)) return json(response, 404, { error: 'Not found' });

  if (pathname === '/p' || pathname === '/player') {
    if (!['GET', 'HEAD'].includes(request.method)) {
      response.setHeader('Allow', 'GET, HEAD');
      return json(response, 405, { error: 'Méthode non autorisée' });
    }
    response.writeHead(302, { Location: playerDownloadUrl, 'Cache-Control': 'no-store, max-age=0', Pragma: 'no-cache', 'X-Robots-Tag': 'noindex, nofollow, noarchive' });
    return response.end();
  }

  if (pathname === '/api/health') return json(response, 200, { status: 'ok', service: 'js-innovia-site', backend: 'nova' });

  // Téléchargement d'une pièce jointe Elynea rangée sur le serveur (lien signé envoyé au cockpit).
  if (pathname.startsWith('/api/elynea-files/')) {
    if (request.method !== 'GET' && request.method !== 'HEAD') { response.setHeader('Allow', 'GET, HEAD'); return json(response, 405, { error: 'Méthode non autorisée' }); }
    if (!allow(request, 'elynea-files-download', 120, 10 * 60_000)) return json(response, 429, { error: 'Trop de demandes.' });
    const params = new URL(request.url, 'http://local').searchParams;
    let path = '';
    try { path = decodeURIComponent(pathname.slice('/api/elynea-files/'.length)); } catch { path = ''; }
    const file = elyneaFiles.open ? await elyneaFiles.open(path, params.get('exp'), params.get('sig')) : null;
    if (!file) return json(response, 404, { error: 'Fichier introuvable ou lien expiré.' });
    response.writeHead(200, {
      'Content-Type': file.type,
      'Content-Length': file.size,
      'Content-Disposition': `attachment; filename="${file.name.replace(/"/g, '')}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex, nofollow',
    });
    if (request.method === 'HEAD') return response.end();
    return file.stream().pipe(response);
  }

  if (pathname.startsWith('/api/shop/')) {
    try {
      if (pathname === '/api/shop/webhook') {
        if (request.method !== 'POST') { response.setHeader('Allow', 'POST'); return json(response, 405, { error: 'Méthode non autorisée' }); }
        return json(response, 200, await handleStripeWebhook(await readRaw(request), request.headers['stripe-signature']));
      }
      if (pathname === '/api/shop/status' && request.method === 'GET') return json(response, 200, shopStatus());
      if (pathname === '/api/shop/checkout') {
        if (request.method !== 'POST') { response.setHeader('Allow', 'POST'); return json(response, 405, { error: 'Méthode non autorisée' }); }
        if (!allow(request, 'checkout', 10, 10 * 60_000)) return json(response, 429, { error: 'Trop de tentatives. Réessayez dans quelques minutes.' });
        return json(response, 200, await createCheckoutSession(await readJson(request)));
      }
      if (pathname === '/api/shop/session' && request.method === 'GET') {
        if (!allow(request, 'checkout-session', 30)) return json(response, 429, { error: 'Trop de requêtes.' });
        const sessionId = new URL(request.url, 'http://localhost').searchParams.get('id') || '';
        return json(response, 200, await getCheckoutSummary(sessionId));
      }
      return json(response, 404, { error: 'Not found' });
    } catch (error) {
      const status = error instanceof ShopError ? error.statusCode : (error.message === 'payload-too-large' ? 413 : 500);
      if (!(error instanceof ShopError)) console.error('[shop]', error.message);
      return json(response, status, { error: error instanceof ShopError ? error.message : 'Paiement momentanément indisponible.' });
    }
  }
  if (pathname.startsWith('/api/platform/')) {
    if (!allow(request)) return json(response, 429, { error: 'Trop de requêtes. Réessayez dans une minute.' });
    try {
      const url = new URL(request.url, 'http://localhost');
      if (pathname.startsWith('/api/platform/data/')) {
        const suffix = pathname.slice('/api/platform/data/'.length);
        if (!/^[A-Za-z][A-Za-z0-9_]*(\/[A-Za-z0-9_-]+)?$/.test(suffix)) return json(response, 400, { error: 'Ressource invalide' });
        const table = suffix.split('/')[0];
        const canRead = request.method === 'GET' && publicReadTables.has(table);
        const canWrite = request.method === 'POST' && publicWriteTables.has(table) && !suffix.includes('/');
        if (!canRead && !canWrite) return json(response, 403, { error: 'Cette opération est réservée au cockpit NOVA' });
        const upstreamSuffix = request.method === 'POST' && table === 'Lead' ? 'Contact' : suffix;
        let body;
        if (canWrite) {
          body = await readJson(request);
          await recordPrivacyConsent(body, request);
          body = withoutPrivacyProof(body);
        }
        return await proxyAgent(request, response, `/data/${upstreamSuffix}${url.search}`, body);
      }
      if (request.method !== 'POST') { response.setHeader('Allow', 'POST'); return json(response, 405, { error: 'Méthode non autorisée' }); }
      if (pathname === '/api/platform/functions/uploadElyneaFile') {
        // Fichier brut (pas de JSON) : photo ou PDF joint à une demande transmise à Julien.
        if (!allow(request, 'elynea-files', 12, 10 * 60_000)) return json(response, 429, { error: 'Trop de fichiers envoyés. Réessayez dans quelques minutes.' });
        if (request.headers['x-elynea-consent'] !== 'true') return json(response, 400, { error: 'Votre accord est requis avant l’envoi d’un fichier.' });
        if (!elyneaFiles.configured || !elyneaSiteKey || elyneaSiteKey.length < 32) {
          console.error('[elynea-files] file storage or ELYNEA_SITE_KEY is not configured');
          return json(response, 503, { error: 'L’envoi de fichiers n’est pas disponible pour le moment.' });
        }
        const buffer = await readBuffer(request);
        const type = sniffType(buffer);
        if (!type) return json(response, 415, { error: 'Formats acceptés : photo (JPG, PNG, WebP, GIF, HEIC) ou PDF.' });
        const name = safeFileName(request.headers['x-file-name'], type);
        try {
          const saved = await elyneaFiles.save({ buffer, name });
          const ref = { ...saved, name, type, size: buffer.length, storedAt: new Date().toISOString() };
          return json(response, 201, { ref: signFileRef(ref, elyneaSiteKey), name, size: buffer.length });
        } catch (error) {
          console.error('[elynea-files] upload failed:', error.message);
          return json(response, 502, { error: 'Le fichier n’a pas pu être enregistré. Merci de réessayer.' });
        }
      }
      const body = await readJson(request);
      if (pathname === '/api/platform/functions/realtimeCall') {
        const sdp = String(body.sdp || '');
        if (!sdp || sdp.length > 200_000 || !sdp.includes('v=0')) return json(response, 400, { error: 'Offre WebRTC invalide' });
        const upstream = await agentFetch('/realtime/call', {
          method: 'POST',
          body: JSON.stringify({
            sdp,
            economy: body.economy === true,
            pageContext: sanitizeRealtimePageContext(body.pageContext),
          }),
        });
        const data = await upstream.json().catch(() => ({}));
        return json(response, upstream.ok ? 200 : 502, upstream.ok ? data : { error: data.error || 'Connexion vocale indisponible' });
      }
      if (pathname === '/api/platform/functions/analyzeSEO') {
        try {
          return json(response, 200, await auditSeo({
            url: body.url,
            competitors: body.competitors,
          }));
        } catch (error) {
          const status = error instanceof SeoAuditError ? error.statusCode : 502;
          console.error('[seo-audit]', error.message);
          return json(response, status, { error: error.message || 'Analyse SEO impossible' });
        }
      }
      if (pathname === '/api/platform/functions/publicChat') {
        const messages = Array.isArray(body.messages) ? body.messages.slice(-10).map(({ role, content }) => ({
          role: role === 'assistant' ? 'assistant' : 'user',
          content: String(content || '').slice(0, 1000),
        })).filter(({ content }) => content.trim()) : [];
        if (!messages.length) return json(response, 400, { error: 'Message requis' });
        try {
          const upstream = await fetch(elyneaUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ messages }),
            signal: AbortSignal.timeout(AGENT_TIMEOUT_MS),
          });
          const data = await upstream.json().catch(() => ({}));
          const qualification = upstream.ok && data.qualification ? data.qualification : { can_submit: false, handoff_suggested: false };
          return json(response, 200, {
            message: safeCommercialMessage(upstream.ok ? data.message : '', messages, qualification),
            source: upstream.ok ? 'nova' : 'guided-fallback',
            qualification,
          });
        } catch (_error) {
          return json(response, 200, { message: commercialFallback(messages), source: 'guided-fallback', qualification: { can_submit: false, handoff_suggested: false } });
        }
      }
      if (pathname === '/api/platform/functions/submitElyneaRequest') {
        if (!elyneaSiteKey || elyneaSiteKey.length < 32) {
          console.error('[elynea] ELYNEA_SITE_KEY is missing or too short');
          return json(response, 503, { error: 'La demande n’a pas été transmise. Merci de réessayer plus tard.' });
        }
        try {
          await recordPrivacyConsent(body, request);
          const upstream = await fetch(elyneaSubmitUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-elynea-site-key': elyneaSiteKey },
            body: JSON.stringify({
              messages: withAttachments(body),
              contact: body.contact || {},
              consent: body.consent === true,
              idempotency_key: String(body.idempotency_key || ''),
            }),
            signal: AbortSignal.timeout(AGENT_TIMEOUT_MS),
          });
          const data = await upstream.json().catch(() => ({}));
          if (!upstream.ok || data.transmitted !== true || data.verified !== true || !data.request_id || !data.journal_id) {
            console.error('[elynea] Cockpit handoff rejected:', upstream.status, data.error || 'missing proof');
            return json(response, 502, { error: 'La demande n’a pas été transmise. Vérifiez vos informations puis réessayez.' });
          }
          return json(response, 201, {
            transmitted: true,
            verified: true,
            request_id: data.request_id,
            journal_id: data.journal_id,
            status: data.status,
          });
        } catch (error) {
          console.error('[elynea] Cockpit handoff failed:', error.message);
          return json(response, 502, { error: 'La demande n’a pas été transmise. Merci de réessayer.' });
        }
      }
      if (pathname === '/api/platform/functions/receiveLead') {
        await recordPrivacyConsent(body, request);
        const upstream = await agentFetch('/data/Contact', { method: 'POST', body: JSON.stringify(withoutPrivacyProof(body)) });
        return json(response, upstream.ok ? 200 : 502, await upstream.json().catch(() => ({})));
      }
      if (pathname === '/api/platform/llm') {
        // Générations publiques payées par le compte serveur : quota serré et taille bornée.
        if (!allow(request, 'llm', LLM_LIMIT_PER_WINDOW, LLM_WINDOW_MS)) return json(response, 429, { error: 'Limite de générations atteinte. Réessayez plus tard.' });
        const prompt = String(body.prompt || '').trim();
        if (!prompt) return json(response, 400, { error: 'Demande vide' });
        if (prompt.length > LLM_MAX_PROMPT_CHARS) return json(response, 413, { error: 'Demande trop longue' });
        const upstream = await agentFetch('/chat', { method: 'POST', body: JSON.stringify({ message: prompt, session_id: `site-${randomUUID()}` }) });
        const data = await upstream.json().catch(() => ({}));
        return json(response, upstream.ok ? 200 : 502, data.response || data.reply || data.message ? { response: data.response || data.reply || data.message } : data);
      }
      return json(response, 501, { error: 'Fonction disponible uniquement dans NOVA' });
    } catch (error) {
      console.error('[platform]', error.message);
      return json(response, error.message === 'payload-too-large' ? 413 : 502, { error: 'Service NOVA momentanément indisponible' });
    }
  }

  const relativePath = normalize(pathname).replace(/^([/\\])+/, '');
  let filePath = join(dist, relativePath);
  // Dossier statique avec sa propre page d'accueil (ex. /nouveau/) : on sert son index.html.
  if (relativePath && filePath.startsWith(dist) && existsSync(filePath) && statSync(filePath).isDirectory() && existsSync(join(filePath, 'index.html'))) {
    if (!pathname.endsWith('/')) {
      response.writeHead(308, { Location: `${pathname}/` });
      return response.end();
    }
    filePath = join(filePath, 'index.html');
  }
  if (!filePath.startsWith(dist) || !existsSync(filePath) || !statSync(filePath).isFile()) filePath = join(dist, 'index.html');

  if (pathname === '/paiement-reussi' || pathname === '/catalogue-tarifs-brouillon' || pathname === '/validation' || pathname.startsWith('/validation/')) {
    response.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  }
  return serveStaticFile(request, response, filePath);
}).listen(port, '0.0.0.0', () => console.log(`JS-Innov.IA listening on 0.0.0.0:${port}`));
