const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const load = () => import(pathToFileURL(path.resolve(__dirname, '..', 'server-elynea-files.mjs')).href);
const SECRET = 'x'.repeat(40);

test('the real file type comes from its content, not from its announced name', async () => {
  const { sniffType } = await load();
  const pad = (head) => Buffer.concat([head, Buffer.alloc(32)]);
  assert.equal(sniffType(pad(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))), 'image/jpeg');
  assert.equal(sniffType(pad(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))), 'image/png');
  assert.equal(sniffType(pad(Buffer.from('%PDF-1.7'))), 'application/pdf');
  assert.equal(sniffType(pad(Buffer.from('RIFF\0\0\0\0WEBP'))), 'image/webp');
  assert.equal(sniffType(pad(Buffer.from('\0\0\0\x18ftypheic'))), 'image/heic');
  assert.equal(sniffType(pad(Buffer.from('<script>alert(1)</script>'))), null);
  assert.equal(sniffType(pad(Buffer.from('MZ\x90\0'))), null);
  assert.equal(sniffType(Buffer.from([0xff, 0xd8])), null);
});

test('file names are cleaned and get the extension of their real type', async () => {
  const { safeFileName } = await load();
  assert.equal(safeFileName(encodeURIComponent('Façade été.png'), 'image/png'), 'Facade-ete.png');
  assert.equal(safeFileName(encodeURIComponent('../../etc/passwd'), 'application/pdf'), 'passwd.pdf');
  assert.equal(safeFileName(encodeURIComponent('photo.exe'), 'image/jpeg'), 'photo.jpg');
  assert.equal(safeFileName('', 'image/webp'), 'fichier.webp');
});

test('only references signed by the server, and less than a day old, are accepted', async () => {
  const { signFileRef, verifyFileRef } = await load();
  const now = Date.parse('2026-11-29T20:00:00Z');
  const ref = { path: '/Js-Innov.IA/Elynea/Pieces-jointes/2026-11/a.png', name: 'a.png', storedAt: new Date(now).toISOString() };
  const token = signFileRef(ref, SECRET);
  assert.deepEqual(verifyFileRef(token, SECRET, now + 1000), ref);
  assert.equal(verifyFileRef(token, 'y'.repeat(40), now), null);
  const forged = `${Buffer.from(JSON.stringify({ ...ref, path: '/Autre/secret.pdf' })).toString('base64url')}.${token.split('.')[1]}`;
  assert.equal(verifyFileRef(forged, SECRET, now), null);
  assert.equal(verifyFileRef(token, SECRET, now + 25 * 60 * 60 * 1000), null);
  assert.equal(verifyFileRef('nimporte quoi', SECRET, now), null);
});

test('attachments are added as an Elynea line so the request subject stays the visitor need', async () => {
  const { attachmentsMessage } = await load();
  const message = attachmentsMessage([{ name: 'logo.png', path: '/E/logo.png' }, { name: 'devis.pdf', path: '/E/devis.pdf' }]);
  assert.equal(message.role, 'assistant');
  assert.match(message.content, /^\[Pièces jointes archivées\]\nlogo\.png — \/E\/logo\.png\ndevis\.pdf — \/E\/devis\.pdf$/);
});

test('the Dropbox store refuses to run without credentials and uploads with a refreshed token', async () => {
  const { createDropboxStore } = await load();
  await assert.rejects(createDropboxStore({ appKey: '', appSecret: '', refreshToken: '' }).save({ buffer: Buffer.alloc(1), name: 'a.png' }), /dropbox-not-configured/);

  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    if (url.includes('oauth2/token')) return new Response(JSON.stringify({ access_token: 'tok', expires_in: 14400 }), { status: 200 });
    const arg = JSON.parse(options.headers['Dropbox-API-Arg']);
    return new Response(JSON.stringify({ path_display: arg.path }), { status: 200 });
  };
  const store = createDropboxStore({ appKey: 'k', appSecret: 's', refreshToken: 'r', root: '/Racine', fetchImpl });
  const saved = await store.save({ buffer: Buffer.from('x'), name: 'logo.png', now: new Date('2026-11-29T20:00:00Z') });
  assert.match(saved.path, /^\/Racine\/2026-11\/2026-11-29-[0-9a-f]{8}-logo\.png$/);
  assert.equal(calls[1].options.headers.Authorization, 'Bearer tok');
  assert.equal(JSON.parse(calls[1].options.headers['Dropbox-API-Arg']).mode, 'add');
  await store.save({ buffer: Buffer.from('y'), name: 'b.png' });
  assert.equal(calls.filter((c) => c.url.includes('oauth2/token')).length, 1);
});

test('the server wires the upload route, the signed attachments and ships the module in the image', () => {
  const fs = require('node:fs');
  const root = path.resolve(__dirname, '..');
  const server = fs.readFileSync(path.join(root, 'server.mjs'), 'utf8');
  const dockerfile = fs.readFileSync(path.join(root, 'Dockerfile'), 'utf8');
  assert.match(server, /\/api\/platform\/functions\/uploadElyneaFile/);
  assert.match(server, /x-elynea-consent/);
  assert.match(server, /messages: withAttachments\(body\)/);
  assert.match(dockerfile, /server-elynea-files\.mjs/);
  assert.match(dockerfile, /ELYNEA_FILES_DIR=\/app\/data\/elynea-fichiers/);
  assert.match(server, /\/api\/elynea-files\//);
});

test('files are kept on the server and only a signed link opens them', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const { createDiskStore, verifyDownload } = await load();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'elynea-'));
  const store = createDiskStore({ dir, publicUrl: 'https://www.jsinnovia.com', linkDays: 180, secret: SECRET });
  const saved = await store.save({ buffer: Buffer.from('%PDF-1.7 test'), name: 'devis.pdf', now: new Date() });
  assert.match(saved.path, /^serveur:\d{4}-\d{2}\/\d{4}-\d{2}-\d{2}-[0-9a-f]{8}-devis\.pdf$/);
  const url = new URL(saved.url);
  assert.equal(url.origin, 'https://www.jsinnovia.com');
  const rel = decodeURIComponent(url.pathname.replace('/api/elynea-files/', ''));
  const exp = url.searchParams.get('exp');
  const sig = url.searchParams.get('sig');
  assert.equal(fs.statSync(path.join(dir, rel)).mode & 0o777, 0o600);

  const file = await store.open(rel, exp, sig);
  assert.equal(file.type, 'application/pdf');
  assert.equal(file.name, 'devis.pdf');
  assert.equal(await store.open(rel, exp, sig.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'))), null);
  assert.equal(await store.open(rel, String(Number(exp) + 1), sig), null);
  assert.equal(await store.open('../../etc/passwd', exp, sig), null);
  assert.equal(verifyDownload(rel, Date.now() - 1, sig, SECRET), false);

  assert.equal(await store.purge(Date.now()), 0);
  assert.equal(await store.purge(Date.now() + 366 * 24 * 60 * 60 * 1000), 1);
  assert.equal(fs.existsSync(path.join(dir, rel)), false);
});

test('the server store is chosen as soon as a folder is configured', async () => {
  const { createFileStore } = await load();
  assert.equal(createFileStore({ env: { ELYNEA_FILES_DIR: '/tmp/x' } }).kind, 'disk');
  assert.equal(createFileStore({ env: {} }).kind, 'dropbox');
  assert.equal(createFileStore({ env: { ELYNEA_FILES_DIR: '/tmp/x', ELYNEA_FILES_STORE: 'dropbox' } }).kind, 'dropbox');
});
