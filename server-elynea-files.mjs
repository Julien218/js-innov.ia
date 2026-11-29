// Pièces jointes envoyées à Elynea depuis le site public.
// Le fichier est vérifié (type réel, taille), rangé dans Dropbox, puis référencé dans la demande
// transmise au cockpit — même convention « [Pièces jointes archivées] » que le chat du cockpit.
// La référence rendue au navigateur est signée : le visiteur ne peut pas désigner un autre fichier.
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_FILES_PER_REQUEST = 3;
export const REF_TTL_MS = 24 * 60 * 60 * 1000;

const TYPES = {
  'image/jpeg': { ext: '.jpg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  'image/png': { ext: '.png', test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  'image/gif': { ext: '.gif', test: (b) => b.subarray(0, 4).toString('latin1') === 'GIF8' },
  'image/webp': { ext: '.webp', test: (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
  'image/heic': { ext: '.heic', test: (b) => b.subarray(4, 8).toString('latin1') === 'ftyp' && /^(heic|heix|hevc|mif1|msf1)$/.test(b.subarray(8, 12).toString('latin1')) },
  'application/pdf': { ext: '.pdf', test: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
};
TYPES['image/heif'] = TYPES['image/heic'];

export const ACCEPTED_TYPES = Object.keys(TYPES);

// Type réel d'après le contenu : on ne fait pas confiance au type annoncé par le navigateur.
export const sniffType = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  for (const [type, { test }] of Object.entries(TYPES)) if (test(buffer)) return type === 'image/heif' ? 'image/heic' : type;
  return null;
};

export const safeFileName = (raw, type) => {
  let name = '';
  try { name = decodeURIComponent(String(raw || '')); } catch { name = String(raw || ''); }
  name = name.split(/[\\/]/).pop().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9._ -]/g, '').replace(/\s+/g, '-').replace(/^\.+/, '').slice(0, 80);
  const ext = TYPES[type]?.ext || '';
  const base = name.replace(/\.[A-Za-z0-9]{1,5}$/, '') || 'fichier';
  return `${base}${ext}`;
};

const b64url = (value) => Buffer.from(value).toString('base64url');
const sign = (payload, secret) => createHmac('sha256', secret).update(payload).digest('base64url');

export const signFileRef = (ref, secret) => {
  const payload = b64url(JSON.stringify(ref));
  return `${payload}.${sign(payload, secret)}`;
};

export const verifyFileRef = (token, secret, now = Date.now()) => {
  const [payload, signature] = String(token || '').split('.');
  if (!payload || !signature || !secret) return null;
  const expected = Buffer.from(sign(payload, secret));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  let ref;
  try { ref = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); } catch { return null; }
  const storedAt = Date.parse(ref?.storedAt);
  if (!ref?.path || !ref?.name || !Number.isFinite(storedAt) || now - storedAt > REF_TTL_MS || storedAt - now > 5 * 60_000) return null;
  return ref;
};

// Message ajouté à la demande : rôle « assistant » pour ne pas remplacer l'objet de la demande
// (le cockpit prend le dernier message du visiteur comme objet).
export const attachmentsMessage = (refs) => ({
  role: 'assistant',
  content: `[Pièces jointes archivées]\n${refs.map((ref) => `${ref.name} — ${ref.path}`).join('\n')}`.slice(0, 1000),
});

const dropboxApiArg = (value) => JSON.stringify(value).replace(/[^\x20-\x7E]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

export const createDropboxStore = ({
  appKey = process.env.DROPBOX_APP_KEY || '',
  appSecret = process.env.DROPBOX_APP_SECRET || '',
  refreshToken = process.env.DROPBOX_REFRESH_TOKEN || '',
  root = process.env.ELYNEA_FILES_DROPBOX_PATH || '/Js-Innov.IA/Elynea/Pieces-jointes',
  fetchImpl = fetch,
} = {}) => {
  let token = null;
  let expiresAt = 0;
  const configured = Boolean(appKey && appSecret && refreshToken);

  const accessToken = async () => {
    if (token && Date.now() < expiresAt) return token;
    const response = await fetchImpl('https://api.dropbox.com/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: appKey, client_secret: appSecret }),
      signal: AbortSignal.timeout(15_000),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.access_token) throw new Error('dropbox-token');
    token = data.access_token;
    expiresAt = Date.now() + Math.max(60, (data.expires_in || 3600) - 60) * 1000;
    return token;
  };

  const save = async ({ buffer, name, now = new Date() }) => {
    if (!configured) throw new Error('dropbox-not-configured');
    const month = now.toISOString().slice(0, 7);
    const path = `${root.replace(/\/$/, '')}/${month}/${now.toISOString().slice(0, 10)}-${randomUUID().slice(0, 8)}-${name}`;
    const response = await fetchImpl('https://content.dropboxapi.com/2/files/upload', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${await accessToken()}`,
        'Content-Type': 'application/octet-stream',
        'Dropbox-API-Arg': dropboxApiArg({ path, mode: 'add', autorename: true, mute: true }),
      },
      body: buffer,
      signal: AbortSignal.timeout(60_000),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.path_display) throw new Error(`dropbox-upload-${response.status}`);
    return data.path_display;
  };

  return { configured, save };
};

export const readBuffer = async (request, limit = MAX_FILE_BYTES) => {
  const declared = Number(request.headers?.['content-length'] || 0);
  if (declared > limit) throw new Error('payload-too-large');
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw new Error('payload-too-large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
};
