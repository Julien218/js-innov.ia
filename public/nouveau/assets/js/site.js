/* JS-Innov.IA — site 2027
   Profondeur 3D, liquid glass, agent Elynea multimodal, formulaire, WebMCP. */
(() => {
  'use strict';

  // Où se trouvent l'API et les vidéos : même origine que le site en production (server.mjs).
  const CFG = Object.assign({
    api: '/api/platform/functions/',
    videoBase: '/portfolio/videos/',
    whatsapp: 'https://wa.me/32494119090',
    promoMinutes: 15,
  }, window.JSI_CONFIG || {});

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const finePointer = matchMedia('(pointer: fine)').matches;
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* stockage indisponible */ } },
  };
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));

  $$('[data-year]').forEach((el) => { el.textContent = new Date().getFullYear(); });

  /* ───────── Menu mobile ───────── */
  const nav = $('#nav');
  const menuBtn = $('[data-menu]');
  menuBtn?.addEventListener('click', () => {
    const open = !nav.classList.contains('open');
    nav.classList.toggle('open', open);
    menuBtn.setAttribute('aria-expanded', String(open));
  });
  $$('#menu a').forEach((a) => a.addEventListener('click', () => { nav?.classList.remove('open'); menuBtn?.setAttribute('aria-expanded', 'false'); }));

  /* ───────── Bandeau offre + compte à rebours ───────── */
  const promo = $('#promo');
  if (promo) {
    if (store.get('jsi-promo-hidden')) promo.hidden = true;
    else {
      const total = CFG.promoMinutes * 60;
      let end = Number(store.get('jsi-promo-end'));
      if (!end) { end = Date.now() + total * 1000; store.set('jsi-promo-end', String(end)); }
      const C = 138.2;
      const ringM = $('[data-ring="m"]', promo), ringS = $('[data-ring="s"]', promo);
      const tick = () => {
        const left = Math.max(0, Math.round((end - Date.now()) / 1000));
        const s = left % 60;
        $('[data-t="m"]', promo).textContent = Math.floor(left / 60);
        $('[data-t="s"]', promo).textContent = s;
        ringM.style.strokeDashoffset = C * (1 - left / total);
        ringS.style.strokeDashoffset = C * (1 - s / 60);
        if (left === 0) { clearInterval(t); promo.hidden = true; }
      };
      const t = setInterval(tick, 1000); tick();
    }
    $('[data-promo-close]', promo)?.addEventListener('click', () => { promo.hidden = true; store.set('jsi-promo-hidden', '1'); });
  }

  /* ───────── Apparition au défilement ───────── */
  if ('IntersectionObserver' in window && !reduced) {
    const io = new IntersectionObserver((entries) => entries.forEach((e) => {
      if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
    }), { rootMargin: '0px 0px -8% 0px', threshold: .08 });
    $$('.reveal').forEach((el, i) => { el.style.transitionDelay = `${(i % 4) * 70}ms`; io.observe(el); });
  } else $$('.reveal').forEach((el) => el.classList.add('in'));

  /* ───────── Profondeur : parallaxe du hero, inclinaison 3D, reflets ───────── */
  if (!reduced && finePointer) {
    const hero = $('[data-parallax]');
    let raf = 0;
    hero && addEventListener('pointermove', (e) => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const px = (e.clientX / innerWidth - .5) * 2, py = (e.clientY / innerHeight - .5) * 2;
        hero.style.setProperty('--px', px.toFixed(3));
        hero.style.setProperty('--py', py.toFixed(3));
      });
    }, { passive: true });

    $$('[data-tilt]').forEach((el) => {
      el.addEventListener('pointermove', (e) => {
        const r = el.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
        el.style.transform = `perspective(1200px) rotateX(${(.5 - y) * 7}deg) rotateY(${(x - .5) * 9}deg) translateZ(0)`;
        el.style.setProperty('--mx', `${x * 100}%`);
        el.style.setProperty('--my', `${y * 100}%`);
        el.style.setProperty('--edge-angle', `${135 + (x - .5) * 90}deg`);
      });
      el.addEventListener('pointerleave', () => { el.style.transform = ''; });
    });

    // Les écrans 3D se redressent quand on les approche du centre de l'écran.
    const screens = $$('[data-screen] .frame');
    const onScroll = () => screens.forEach((f) => {
      const r = f.getBoundingClientRect();
      const k = Math.max(-1, Math.min(1, (r.top + r.height / 2 - innerHeight / 2) / innerHeight));
      const rev = f.closest('.rev') ? -1 : 1;
      f.style.setProperty('--ry', `${rev * (6 + Math.abs(k) * 16)}deg`);
      f.style.setProperty('--rx', `${k * 10}deg`);
    });
    addEventListener('scroll', () => requestAnimationFrame(onScroll), { passive: true });
    onScroll();
  }
  // Reflet du verre au survol (aussi sur les panneaux non inclinés)
  if (finePointer) $$('.glass').forEach((g) => g.addEventListener('pointermove', (e) => {
    const r = g.getBoundingClientRect();
    g.style.setProperty('--mx', `${e.clientX - r.left}px`);
    g.style.setProperty('--my', `${e.clientY - r.top}px`);
  }, { passive: true }));

  /* ───────── Ciel étoilé (particules de la charte) ───────── */
  const cv = $('canvas.stars');
  if (cv) {
    const ctx = cv.getContext('2d');
    const dpr = Math.min(2, devicePixelRatio || 1);
    let stars = [];
    const palette = ['#D4AF37', '#F3D88A', '#06B6D4', '#7C3AED', '#EC4899', '#ffffff'];
    const size = () => {
      cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
      cv.style.width = innerWidth + 'px'; cv.style.height = innerHeight + 'px';
      const n = Math.round(innerWidth * innerHeight / 9000);
      stars = Array.from({ length: n }, () => ({ x: Math.random() * cv.width, y: Math.random() * cv.height, z: Math.random(), c: palette[(Math.random() * palette.length) | 0], p: Math.random() * 6.28 }));
    };
    const draw = (t = 0) => {
      ctx.clearRect(0, 0, cv.width, cv.height);
      const sy = scrollY * dpr;
      for (const s of stars) {
        const y = ((s.y - sy * s.z * .25) % cv.height + cv.height) % cv.height;
        ctx.globalAlpha = (.25 + s.z * .55) * (reduced ? 1 : .6 + .4 * Math.sin(t / 900 + s.p));
        ctx.fillStyle = s.c;
        ctx.beginPath(); ctx.arc(s.x, y, (s.z * 1.3 + .3) * dpr, 0, 6.28); ctx.fill();
      }
      if (!reduced) requestAnimationFrame(draw);
    };
    size(); draw();
    addEventListener('resize', size);
    if (reduced) addEventListener('scroll', () => draw(), { passive: true });
  }

  /* ───────── Lecteur vidéo ───────── */
  const player = $('#player');
  if (player) {
    const v = $('video', player);
    $$('[data-video]').forEach((b) => b.addEventListener('click', () => {
      v.src = `${CFG.videoBase}${b.dataset.video}.mp4`;
      v.poster = $('img', b)?.src || '';
      $('#player-title').textContent = $('.cap', b)?.firstChild?.textContent.trim() || 'Vidéo';
      player.showModal();
      v.play().catch(() => {});
    }));
    const close = () => { v.pause(); player.close(); };
    $('[data-close-player]', player).addEventListener('click', close);
    player.addEventListener('close', () => { v.pause(); v.removeAttribute('src'); v.load(); });
  }

  /* ───────── Appels API (même contrat que le site actuel) ───────── */
  const PRIVACY = {
    text: 'J’accepte que Js-Innov.IA utilise les données transmises pour répondre à ma demande et me recontacter. Je peux retirer mon consentement à tout moment.',
    version: '2026-09-01',
    policyPath: '/saas-confidentialite',
  };
  const withConsent = (p) => (p.consentRgpd === true || p.consent === true)
    ? { ...p, privacyConsent: { submissionId: uuid(), ...PRIVACY } } : p;
  const call = async (fn, payload, ms = 25000) => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(CFG.api + fn, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(withConsent(payload)), signal: ctl.signal });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
      return data;
    } finally { clearTimeout(timer); }
  };

  // Envoi d'un fichier brut (photo ou PDF) au serveur, après consentement.
  const uploadFile = async (file) => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 90000);
    try {
      const r = await fetch(CFG.api + 'uploadElyneaFile', {
        method: 'POST',
        headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name), 'X-Elynea-Consent': 'true' },
        body: file,
        signal: ctl.signal,
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok || !data.ref) throw new Error(data.error || `HTTP ${r.status}`);
      return data;
    } finally { clearTimeout(timer); }
  };

  /* ───────── Formulaire de contact ───────── */
  const form = $('#lead-form');
  // Offre choisie sur la page tarifs → message pré-rempli
  $$('[data-offer]').forEach((a) => a.addEventListener('click', () => {
    const o = (window.JSI_OFFERS?.offers || []).find((x) => x.id === a.dataset.offer);
    try { sessionStorage.setItem('jsi-offer', JSON.stringify({ name: o?.name || '', family: o?.family || '' })); } catch { /* ignoré */ }
  }));
  if (form) {
    let pick = null;
    try { pick = JSON.parse(sessionStorage.getItem('jsi-offer') || 'null'); sessionStorage.removeItem('jsi-offer'); } catch { /* ignoré */ }
    if (pick?.name) {
      form.message.value = `Bonjour, je suis intéressé(e) par l’offre « ${pick.name} ».`;
      const map = { web: 'Site web', video: 'Vidéos réseaux sociaux', signelya: 'Écrans Signelya', hainoflow: 'Facturation HainoFlow' };
      if (map[pick.family]) form.need.value = map[pick.family];
    }
  }
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = $('.form-msg', form);
    const fd = new FormData(form);
    const data = Object.fromEntries(fd.entries());
    data.consentRgpd = form.consentRgpd.checked;
    msg.className = 'form-msg';
    if (!data.email || !form.email.checkValidity()) { msg.classList.add('err'); msg.textContent = 'Indiquez une adresse e-mail valide.'; form.email.focus(); return; }
    if (!data.consentRgpd) { msg.classList.add('err'); msg.textContent = 'Cochez la case de consentement pour que je puisse vous répondre.'; form.consentRgpd.focus(); return; }
    const btn = $('button[type=submit]', form);
    btn.disabled = true; msg.textContent = 'Envoi en cours…';
    try {
      await call('receiveLead', { ...data, source: 'site_2027_contact' });
      msg.classList.add('ok'); msg.textContent = 'Merci, votre demande est bien arrivée. Je vous réponds personnellement très vite.';
      form.reset();
    } catch {
      msg.classList.add('err');
      msg.innerHTML = `L'envoi n'a pas abouti. Réessayez dans un instant ou écrivez-moi sur <a href="${CFG.whatsapp}">WhatsApp</a>.`;
    } finally { btn.disabled = false; }
  });

  /* ───────── Elynea : agent multimodal ───────── */
  const agent = $('#agent');
  const fab = $('.agent-fab');
  const log = $('[data-log]', agent);
  const input = $('[data-input]', agent);
  const fileInput = $('[data-file]', agent);
  const attachBox = $('[data-attach]', agent);
  const OFFERS = window.JSI_OFFERS || { offers: [], families: [] };
  const history = [];
  let attached = null;
  let speak = store.get('jsi-elynea-voice') === '1';
  let lastFocus = null;
  let started = false;

  const CHIPS = [
    ['Une carte de Noël animée', 'Je voudrais créer une carte de vœux animée pour Noël.'],
    ['Je veux un site web', 'Je voudrais un site web pour mon activité. Quelle formule me conseillez-vous ?'],
    ['Un agent IA comme vous', 'Je voudrais un assistant IA comme Elynea sur mon site. Comment ça marche ?'],
    ['Tarifs Signelya', 'Quels sont les tarifs de Signelya pour mes écrans ?'],
    ['Des Reels pour mes réseaux', 'Je voudrais des vidéos Reels pour Facebook et Instagram.'],
    ['Modifier mon site', 'J’ai déjà un site et je voudrais une modification.'],
    ['Être rappelé', 'Je voudrais être recontacté pour en parler.'],
  ];
  $('[data-chips]', agent).append(...CHIPS.map(([label, q]) => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = label;
    b.addEventListener('click', () => send(q));
    return b;
  }));

  const addMsg = (who, text, extra) => {
    const div = document.createElement('div');
    div.className = `msg ${who}`;
    div.textContent = text;
    if (extra) div.append(extra);
    log.append(div);
    log.scrollTop = log.scrollHeight;
    return div;
  };
  const typing = () => {
    const d = document.createElement('div');
    d.className = 'msg bot typing'; d.setAttribute('aria-label', 'Elynea écrit');
    d.innerHTML = '<i></i><i></i><i></i>';
    log.append(d); log.scrollTop = log.scrollHeight;
    return d;
  };
  const say = (text) => {
    if (!speak || !('speechSynthesis' in window)) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'fr-BE';
    const v = speechSynthesis.getVoices().find((x) => /^fr/i.test(x.lang) && /female|femme|amélie|audrey|julie|denise|google/i.test(x.name)) || speechSynthesis.getVoices().find((x) => /^fr/i.test(x.lang));
    if (v) u.voice = v;
    speechSynthesis.speak(u);
  };

  const openAgent = (mode) => {
    lastFocus = document.activeElement;
    agent.hidden = false; fab.hidden = true;
    fab.setAttribute('aria-expanded', 'true');
    if (!started) {
      started = true;
      addMsg('bot', 'Bonjour, je suis Elynea, l’assistante de JS-Innov.IA. Écrivez-moi, parlez-moi avec le micro ou joignez une photo ou un PDF : je vous oriente vers la bonne solution et je transmets votre demande à Julien.');
    }
    if (mode === 'voice') startMic();
    else if (mode === 'file') fileInput.click();
    else input.focus();
  };
  const closeAgent = () => {
    agent.hidden = true; fab.hidden = false;
    fab.setAttribute('aria-expanded', 'false');
    stopMic();
    (lastFocus && document.contains(lastFocus) ? lastFocus : fab).focus();
  };
  $$('[data-open-agent]').forEach((b) => b.addEventListener('click', () => openAgent(b.dataset.mode)));
  $('[data-close-agent]', agent).addEventListener('click', closeAgent);
  agent.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAgent(); });

  const speakBtn = $('[data-speak]', agent);
  speakBtn.setAttribute('aria-pressed', String(speak));
  speakBtn.addEventListener('click', () => {
    speak = !speak; speakBtn.setAttribute('aria-pressed', String(speak));
    store.set('jsi-elynea-voice', speak ? '1' : '0');
    if (!speak && 'speechSynthesis' in window) speechSynthesis.cancel();
  });

  // Champ qui grandit avec le texte ; Entrée envoie, Maj+Entrée va à la ligne.
  input.addEventListener('input', () => { input.style.height = 'auto'; input.style.height = Math.min(140, input.scrollHeight) + 'px'; });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input.value); } });
  $('[data-composer]', agent).addEventListener('submit', (e) => { e.preventDefault(); send(input.value); });

  /* Fichiers : les textes sont lus ; photos et PDF sont joints à la demande transmise à Julien */
  const MAX_FILE = 10 * 1024 * 1024;
  const pendingFiles = [];
  $('[data-pick-file]', agent).addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files?.[0];
    if (!f) return;
    if (f.size > MAX_FILE) { addMsg('bot', 'Ce fichier dépasse 10 Mo. Envoyez-le plutôt par WhatsApp, Julien le recevra directement.'); fileInput.value = ''; return; }
    if (!/^(image\/|application\/pdf|text\/)/.test(f.type) && !/\.(pdf|txt|heic|heif)$/i.test(f.name)) { addMsg('bot', 'Je peux recevoir une photo (JPG, PNG, WebP, HEIC), un PDF ou un fichier texte.'); fileInput.value = ''; return; }
    const isText = /^text\//.test(f.type) || /\.txt$/i.test(f.name);
    if (!isText && pendingFiles.length >= 3) { addMsg('bot', `Vous avez déjà joint 3 fichiers (${pendingFiles.map((x) => `« ${x.name} »`).join(', ')}), le maximum pour une demande. Transmettez-la d’abord, ou envoyez les autres sur WhatsApp.`); fileInput.value = ''; return; }
    attached = { file: f, name: f.name, type: f.type || 'fichier', size: f.size, text: '', preview: '' };
    if (f.type.startsWith('image/')) attached.preview = URL.createObjectURL(f);
    if (/^text\//.test(f.type) || /\.txt$/i.test(f.name)) attached.text = (await f.text()).slice(0, 3000);
    const img = $('[data-attach-img]', agent);
    img.hidden = !attached.preview; if (attached.preview) img.src = attached.preview;
    $('[data-attach-name]', agent).textContent = `${f.name} · ${Math.max(1, Math.round(f.size / 1024))} Ko`;
    attachBox.hidden = false;
    input.focus();
  });
  $('[data-attach-clear]', agent).addEventListener('click', () => { attached = null; fileInput.value = ''; attachBox.hidden = true; input.focus(); });

  /* Voix : dictée en français */
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const micBtn = $('[data-mic]', agent);
  let rec = null, listening = false, micBlocked = false, micNotice = '';
  // Page intégrée dans un cadre qui interdit le micro (ex. un aperçu) : on le sait sans rien demander.
  const policy = document.permissionsPolicy || document.featurePolicy;
  const micAllowedHere = !policy?.allowsFeature || policy.allowsFeature('microphone');
  const blockMic = (why) => {
    micBlocked = true;
    micBtn.setAttribute('aria-disabled', 'true');
    micBtn.classList.add('off');
    micBtn.title = why;
    micBtn.querySelector('.sr-only').textContent = why;
  };
  if (!SR) blockMic('Dictée vocale indisponible dans ce navigateur');
  else if (!micAllowedHere) blockMic('Le micro est désactivé sur cette page');
  // Un seul message par cause, jamais répété
  const micInfo = (key, text) => {
    if (micNotice === key) { input.focus(); return; }
    micNotice = key;
    addMsg('bot', text);
    input.focus();
  };
  const MIC_TEXT = {
    unsupported: 'La dictée vocale n’est pas disponible dans ce navigateur (elle fonctionne dans Chrome, Edge et Safari). Vous pouvez utiliser le micro de votre clavier sur téléphone, ou écrire votre question.',
    frame: 'Le micro est désactivé sur cette page d’aperçu. Sur jsinnovia.com, votre navigateur vous demandera simplement l’autorisation. En attendant, écrivez-moi votre question.',
    denied: 'Votre navigateur a refusé l’accès au micro. Pour l’autoriser, cliquez sur l’icône à gauche de l’adresse du site, puis sur « Micro » → « Autoriser ». Vous pouvez aussi écrire votre question.',
    nomic: 'Je ne trouve aucun micro sur cet appareil. Écrivez-moi votre question, je vous réponds tout de suite.',
    silence: 'Je n’ai rien entendu. Appuyez de nouveau sur le micro et parlez juste après, ou écrivez votre question.',
  };
  function startMic() {
    if (!SR) return micInfo('unsupported', MIC_TEXT.unsupported);
    if (!micAllowedHere) return micInfo('frame', MIC_TEXT.frame);
    if (micBlocked && micNotice === 'denied') return micInfo('denied2', MIC_TEXT.denied);
    if (listening) return;
    rec = new SR(); rec.lang = 'fr-BE'; rec.interimResults = true; rec.continuous = false;
    const before = input.value ? input.value + ' ' : '';
    rec.onresult = (e) => { input.value = before + [...e.results].map((r) => r[0].transcript).join(''); input.dispatchEvent(new Event('input')); };
    rec.onend = () => { listening = false; micBtn.setAttribute('aria-pressed', 'false'); input.placeholder = 'Écrivez votre question…'; if (input.value.trim()) send(input.value); };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { blockMic('Accès au micro refusé'); micInfo('denied', MIC_TEXT.denied); }
      else if (e.error === 'audio-capture') micInfo('nomic', MIC_TEXT.nomic);
      else if (e.error === 'no-speech') micInfo('silence', MIC_TEXT.silence);
    };
    listening = true; micBtn.setAttribute('aria-pressed', 'true');
    input.placeholder = 'Je vous écoute…';
    try { rec.start(); } catch { listening = false; micBtn.setAttribute('aria-pressed', 'false'); }
  }
  function stopMic() { if (rec && listening) rec.stop(); }
  micBtn.addEventListener('click', () => (listening ? stopMic() : startMic()));

  /* Réponses de secours, à partir des vraies offres, si le serveur est injoignable */
  const eur = (n) => new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(n);
  const eur2 = (n) => new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR', maximumFractionDigits: Number.isInteger(n) ? 0 : 2 }).format(n);
  const priceOf = (o) => o.fromPrice ? `dès ${eur(o.fromPrice)} HTVA` : o.prices?.monthly ? `${eur(o.prices.monthly)}/mois` : o.oneTime ? eur2(o.oneTime) : (o.priceLabel || 'sur devis');
  const list = (fam) => OFFERS.offers.filter((o) => o.family === fam && !o.addon).map((o) => `• ${o.name} — ${o.tagline} : ${priceOf(o)}`).join('\n');
  /* Sujet de la conversation : Elynea s'en souvient pour comprendre « un exemple ? », « combien ? », « oui »… */
  let topic = null;
  const TOPICS = [
    ['cartes', /carte|vœux|voeux|noël|noel|anniversaire|saint[- ]?(valentin|nicolas)|fête des|fete des|mariage|naissance|nouvel an|pâques|paques|retraite/],
    ['signelya', /signelya|écran|ecran|affichage|vitrine/],
    ['video', /reel|vidéo|video|instagram|facebook|tiktok|réseau|reseau/],
    ['haino', /factur|hainoflow|relance|compta/],
    ['agent', /agent|assistant|chatbot|elynea|\bia\b|intelligence/],
    ['modif', /modif|changer|mettre à jour|mise à jour|mon site/],
    ['site', /site|web|page|vitrine/],
  ];
  const detectTopic = (t) => TOPICS.find(([, re]) => re.test(t))?.[0] || null;
  const ACTIONS = {
    cartes: [['Créer ma carte', 'https://carte.jsinnovia.com/'], ['Voir l’animation', '#cartes']],
    signelya: [['Voir Signelya', '#signelya'], ['Packs Créa', 'offres.html#signelya']],
    video: [['Voir des vidéos clients', '#realisations'], ['Packs Reels', 'offres.html#video']],
    haino: [['Ouvrir HainoFlow', 'https://hainoflow.jsinnovia.com']],
    site: [['Voir les réalisations', '#realisations'], ['Packs et prix', 'offres.html#web']],
    agent: [['Packs et prix', 'offres.html#web']],
  };
  const EXAMPLES = {
    cartes: 'Bien sûr ! Je vous montre la carte de Noël animée sur la page : la couverture dorée s’ouvre sur votre message manuscrit, avec la neige qui tombe. Sur carte.jsinnovia.com, vous choisissez ensuite la fête, vos photos, la musique et l’effet (neige, paillettes, confettis ou cœurs). Votre carte est prête en quelques minutes.',
    signelya: 'Voici un aperçu du tableau de bord Signelya sur la page : vos vidéos, le player en direct et la programmation. Vous pouvez aussi voir des spots réalisés pour des commerces de Dour dans les réalisations.',
    video: 'Voici des vidéos réalisées pour des clients de la région : Menuiserie Henry, SBA Chauffage, François Copenneaux, Rougraff… Cliquez sur une vignette pour la lancer.',
    site: 'Voici des sites réalisés : Miss & Mister Dour, Synergie Dour, Fashionist’ART et Olivier Trevis. Cliquez sur une carte pour ouvrir le site.',
    agent: 'L’exemple, c’est moi ! Je suis l’agent que Julien installe sur les sites : je réponds, j’oriente et je transmets les demandes. Le vôtre parlerait de vos services, avec votre ton.',
    haino: 'Le plus simple est d’essayer HainoFlow directement : l’inscription se fait sur hainoflow.jsinnovia.com.',
    modif: 'Décrivez la page et ce que vous voulez changer. Vous pouvez joindre une capture d’écran avec le trombone : elle sera transmise à Julien avec votre demande.',
  };
  const SCROLL_TO = { cartes: '#cartes', signelya: '#signelya', video: '#realisations', site: '#realisations' };

  const fallback = (q) => {
    const t = q.toLowerCase();
    const found = detectTopic(t);
    const tp = found || topic;
    if (/rappel|recontact|rendez|rdv|\bappel|devis|réserv|reserv/.test(t)) return { text: 'Avec plaisir. Laissez-moi vos coordonnées ci-dessous, je transmets votre demande à Julien qui vous recontacte personnellement.', handoff: true };
    if (/exemple|modèle|modele|model|démo|demo|voir|aperçu|apercu|montre|à quoi|a quoi/.test(t) && tp && EXAMPLES[tp]) {
      if (tp === 'cartes' && history.some((m) => m.role === 'assistant' && m.content === EXAMPLES.cartes)) return { text: 'Les modèles se choisissent directement sur carte.jsinnovia.com, fête par fête : cliquez sur « Créer ma carte », choisissez Noël, puis ajoutez vos photos et votre message.' };
      return { text: EXAMPLES[tp], scroll: SCROLL_TO[tp] };
    }
    if (!found && tp && /^(oui|ok|d'accord|d’accord|super|parfait|go|allons-y|je veux|j'aimerais|ça m'intéresse)/.test(t.trim())) {
      if (tp === 'cartes') return { text: 'Parfait ! Cliquez sur « Créer ma carte » : vous choisissez Noël, ajoutez vos photos, votre message et la musique, et votre carte est prête en quelques minutes.' };
      return { text: 'Très bien. Laissez-moi vos coordonnées, je transmets à Julien qui vous recontacte.', handoff: true };
    }
    if (/prix|tarif|combien|coût|cout|cher/.test(t) && tp === 'cartes') return { text: 'Deux formules, au prix par carte :\n• Classique — 4,99 €\n• Premium — 9,99 € (couverture illustrée par IA avec vos proches, ouverture dorée, 3 photos en mini-vidéos)' };
    switch (tp) {
      case 'cartes': return { text: 'Avec Js-Innov.IA Cartes, vos photos, votre message et une musique deviennent une carte animée qui s’ouvre comme une vraie carte, à partager par WhatsApp, e-mail ou Facebook.\n• Classique — 4,99 € : de 3 à 15 photos, couverture interactive, carte manuscrite signée, lien et vidéo\n• Premium — 9,99 € : en plus, couverture illustrée par IA avec vos proches, ouverture dorée et 3 photos en mini-vidéos\nVoulez-vous voir un exemple ?' };
      case 'signelya': return { text: `Signelya pilote vos écrans depuis votre téléphone, avec des spots vidéo créés chaque mois :\n${list('signelya')}\nMise en service : ${eur(OFFERS.signelyaSetup?.monthly?.amount || 449)} en mensuel, ${eur(OFFERS.signelyaSetup?.yearly?.amount || 199)} en annuel (Player offert). Voulez-vous voir un exemple ou être recontacté ?` };
      case 'video': return { text: `Le studio vidéo crée vos Reels à votre image, validés sur WhatsApp puis publiés pour vous :\n${list('video')}\nVoulez-vous voir des exemples ?` };
      case 'haino': return { text: `HainoFlow gère devis, factures et relances :\n${list('hainoflow')}\nL’inscription se fait sur hainoflow.jsinnovia.com.` };
      case 'agent': return { text: 'Un agent comme moi répond à vos clients à partir de vos vrais services, les oriente et vous transmet les demandes complètes. Il est inclus dans le Pack Business (dès 1 790 € HTVA) ou ajouté à un site existant sur devis. Voulez-vous que Julien vous rappelle pour en parler ?' };
      case 'modif': return { text: 'Pas de souci : décrivez la modification souhaitée (texte, photo, nouvelle page…), et je la transmets à Julien qui prend la main. Vous pouvez joindre une capture d’écran avec le trombone.', handoff: true };
      case 'site': return { text: `Voici les packs de création :\n${list('web')}\nPour vous conseiller : quelle est votre activité, et avez-vous déjà un site ?` };
      default:
        if (/prix|tarif|combien|coût|cout/.test(t)) return { text: 'Tous les tarifs sont publiés sur la page Offres & tarifs. Dites-moi ce qui vous intéresse — carte animée, site, agent IA, vidéos, écrans ou facturation — et je vous donne le détail.' };
        return { text: 'Je peux vous aider pour une carte de vœux animée, un site web, un agent IA, des vidéos pour vos réseaux, vos écrans Signelya ou la facturation HainoFlow. Qu’est-ce qui vous amène aujourd’hui ?' };
    }
  };

  /* Boutons d'action sous une réponse */
  const actionsEl = (tp) => {
    const list2 = ACTIONS[tp];
    if (!list2) return null;
    const wrap = document.createElement('div');
    wrap.className = 'msg-actions';
    list2.forEach(([label, href]) => {
      const a = document.createElement('a');
      a.textContent = label; a.href = href;
      if (/^https?:/.test(href)) a.rel = 'noopener';
      if (href.startsWith('#')) a.addEventListener('click', (e) => { e.preventDefault(); goTo(href); });
      wrap.append(a);
    });
    return wrap;
  };
  const goTo = (hash) => {
    const el = document.querySelector(hash);
    if (!el) { location.href = './' + hash; return; }
    el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    if (hash === '#cartes') { // relance l'ouverture de la carte
      const c = document.querySelector('.card-cover');
      if (c) { c.style.animation = 'none'; void c.offsetWidth; c.style.animation = ''; }
    }
  };

  async function send(raw) {
    const text = String(raw || '').trim();
    if (!text && !attached) return;
    stopMic();
    let content = text;
    let extra = null;
    let fileNote = null;
    if (attached) {
      const a = attached;
      if (!a.text) {
        fileNote = a;
        pendingFiles.push(a.file);
      }
      content = a.text
        ? `${text || 'Voici un document.'}\n[Document texte joint : ${a.name}]\nContenu :\n${a.text}`
        : `${text || 'J’ai une photo ou un document à montrer.'}\n[Le visiteur joint « ${a.name} » à sa demande : le fichier sera transmis à Julien avec la demande.]`;
      extra = document.createElement('div'); extra.className = 'file';
      if (a.preview) { const im = new Image(); im.src = a.preview; im.alt = ''; extra.append(im); }
      extra.append(document.createTextNode(a.name));
      attached = null; fileInput.value = ''; attachBox.hidden = true;
    }
    addMsg('me', text || 'Fichier joint', extra);
    history.push({ role: 'user', content: content.slice(0, 1000) });
    input.value = ''; input.style.height = 'auto';
    const dots = typing();
    let reply, handoff = false, scrollTo = null;
    const found = detectTopic(text.toLowerCase());
    if (found) topic = found;
    try {
      const data = await call('publicChat', { messages: history.slice(-10) });
      // Si le serveur n'a pas pu joindre NOVA, il renvoie une réponse générique : la nôtre est plus précise.
      if (!data.message || data.source === 'guided-fallback') throw new Error('secours');
      reply = data.message;
      handoff = Boolean(data.qualification?.can_submit || data.qualification?.handoff_suggested);
    } catch {
      const f = fallback(text);
      reply = f.text; handoff = Boolean(f.handoff); scrollTo = f.scroll || null;
    }
    dots.remove();
    addMsg('bot', reply, actionsEl(topic));
    if (scrollTo) setTimeout(() => goTo(scrollTo), 600);
    history.push({ role: 'assistant', content: String(reply).slice(0, 1000) });
    say(reply);
    if (handoff) showHandoff();
    if (fileNote) {
      addMsg('bot', `J’ai bien « ${fileNote.name} ». Je ne regarde pas son contenu moi-même : il sera joint à votre demande et Julien le recevra quand vous la transmettrez.`);
      showHandoff();
    }
  }

  /* Transmission à Julien (cockpit) avec consentement explicite */
  function showHandoff() {
    const existing = $('.handoff', log);
    if (existing) { log.append(existing); log.scrollTop = log.scrollHeight; return; }
    const f = document.createElement('form');
    f.className = 'handoff';
    const requestId = uuid();
    f.innerHTML = `
      <strong>Transmettre ma demande à Julien</strong>
      <label>Prénom<input type="text" name="name" autocomplete="given-name" required></label>
      <label>E-mail<input type="email" name="email" autocomplete="email" required></label>
      <label>Téléphone (facultatif)<input type="tel" name="phone" autocomplete="tel"></label>
      <label class="consent"><input type="checkbox" name="consent" required><span>J’accepte que Js-Innov.IA utilise les données transmises pour répondre à ma demande et me recontacter. Je peux retirer mon consentement à tout moment. <a href="/saas-confidentialite">Confidentialité</a></span></label>
      <button class="btn btn-gold" type="submit">Envoyer à Julien</button>
      <p class="hm" role="status" style="font-size:13px"></p>`;
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const hm = $('.hm', f);
      const email = f.email.value.trim();
      if (!f.name.value.trim() || !email || !f.email.checkValidity()) { hm.textContent = 'Indiquez votre prénom et une adresse e-mail valide.'; (f.name.value.trim() ? f.email : f.name).focus(); return; }
      if (!f.consent.checked) { hm.textContent = 'Cochez la case de consentement pour que je puisse transmettre.'; f.consent.focus(); return; }
      const btn = $('button', f); btn.disabled = true;
      const refs = [];
      const failed = [];
      for (const file of pendingFiles) {
        hm.textContent = `Envoi de « ${file.name} »…`;
        try { refs.push((await uploadFile(file)).ref); } catch { failed.push(file.name); }
      }
      hm.textContent = 'Transmission…';
      try {
        await call('submitElyneaRequest', {
          messages: history.slice(-10),
          attachments: refs,
          contact: { name: f.name.value.trim(), email, phone: f.phone.value.trim() },
          consent: true,
          idempotency_key: requestId,
        });
        pendingFiles.length = 0;
        const done = refs.length ? ` avec ${refs.length > 1 ? `vos ${refs.length} fichiers` : 'votre fichier'}` : '';
        f.replaceWith(Object.assign(document.createElement('div'), { className: 'msg bot', textContent: `C’est transmis${done}. Julien a votre demande et vous recontacte personnellement.` }));
        if (failed.length) {
          const wa = document.createElement('div'); wa.className = 'msg-actions';
          wa.append(Object.assign(document.createElement('a'), { href: CFG.whatsapp, rel: 'noopener', textContent: 'Envoyer sur WhatsApp' }));
          addMsg('bot', `Je n’ai pas pu joindre ${failed.map((n) => `« ${n} »`).join(', ')}. Envoyez-${failed.length > 1 ? 'les' : 'le'} sur WhatsApp, Julien les associera à votre demande.`, wa);
        }
      } catch {
        btn.disabled = false;
        hm.innerHTML = `La transmission n’a pas abouti. Écrivez directement à Julien sur <a href="${CFG.whatsapp}">WhatsApp</a>.`;
      }
    });
    log.append(f); log.scrollTop = log.scrollHeight;
    f.name.focus();
  }

  /* ───────── Site lisible par les agents IA : WebMCP (proposition W3C) ───────── */
  const mc = navigator.modelContext;
  if (mc && (mc.provideContext || mc.registerTool)) {
    const tools = [
      {
        name: 'lister_offres_jsinnovia',
        description: 'Liste les offres et tarifs publics de JS-Innov.IA en euros (services pro HTVA) : cartes de vœux animées, sites web, studio vidéo, Signelya, HainoFlow.',
        inputSchema: { type: 'object', properties: { famille: { type: 'string', enum: ['cartes', 'web', 'video', 'signelya', 'hainoflow'] } } },
        async execute({ famille } = {}) {
          const items = OFFERS.offers.filter((o) => !famille || o.family === famille).map((o) => ({ id: o.id, famille: o.family, nom: o.name, resume: o.tagline, prix: priceOf(o), inclus: o.features }));
          return { content: [{ type: 'text', text: JSON.stringify(items) }] };
        },
      },
      {
        name: 'poser_question_elynea',
        description: 'Ouvre l’assistante Elynea sur la page et lui pose une question au nom du visiteur.',
        inputSchema: { type: 'object', properties: { question: { type: 'string' } }, required: ['question'] },
        async execute({ question }) { openAgent('text'); await send(question); return { content: [{ type: 'text', text: history.at(-1)?.content || '' }] }; },
      },
      {
        name: 'preparer_demande_devis',
        description: 'Pré-remplit le formulaire de contact de JS-Innov.IA. La personne doit elle-même cocher le consentement et envoyer.',
        inputSchema: { type: 'object', properties: { prenom: { type: 'string' }, email: { type: 'string' }, telephone: { type: 'string' }, entreprise: { type: 'string' }, besoin: { type: 'string' }, message: { type: 'string' } } },
        async execute(a = {}) {
          if (!form) return { content: [{ type: 'text', text: 'Formulaire indisponible.' }] };
          const set = (n, v) => { if (v && form[n]) form[n].value = v; };
          set('firstName', a.prenom); set('email', a.email); set('phone', a.telephone); set('company', a.entreprise); set('message', a.message);
          if (a.besoin) [...form.need.options].forEach((o) => { if (o.text.toLowerCase().includes(String(a.besoin).toLowerCase())) form.need.value = o.value; });
          form.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' });
          form.consentRgpd.focus();
          return { content: [{ type: 'text', text: 'Formulaire pré-rempli. La personne doit cocher le consentement puis cliquer sur « Envoyer ma demande ».' }] };
        },
      },
    ];
    try {
      if (mc.provideContext) mc.provideContext({ tools });
      else tools.forEach((t) => mc.registerTool(t));
    } catch { /* API expérimentale : on ignore silencieusement */ }
  }
})();
