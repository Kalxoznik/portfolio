import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, symlink, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { hashPassword, verifyPassword, signSession, verifySession, passwordTag } from '../lib/auth.mjs';
import { RateLimiter } from '../lib/rate-limit.mjs';
import { createPortal, parseRange } from '../lib/app.mjs';
import { clientPage } from '../lib/pages.mjs';

const SECRET = 'test-secret-test-secret-test-secret';
let dir, portal, base, host;
let clock = Date.now();

const VIDEO = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 256));

async function makeClient(slug, password, extra = {}) {
  const c = path.join(dir, 'clients', slug);
  await mkdir(path.join(c, 'files'), { recursive: true });
  await writeFile(path.join(c, 'client.json'), JSON.stringify({
    title: `Title of ${slug}`, note: 'A <b>note</b>', passwordHash: hashPassword(password),
    createdAt: new Date().toISOString(), expiresAt: null, ...extra,
  }));
  await writeFile(path.join(c, 'files', 'deck.pdf'), `%PDF ${slug} deck`);
  await writeFile(path.join(c, 'files', 'clip.mp4'), VIDEO);
  await writeFile(path.join(c, 'files', 'notes.pptx'), 'pptx');
  await writeFile(path.join(c, 'files', '.hidden.png'), 'secret');
}

before(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'portal-test-'));
  await makeClient('acme', 'acme-pass');
  await makeClient('globex', 'globex-pass');
  await makeClient('initech', 'initech-pass');
  await makeClient('old', 'old-pass', { expiresAt: new Date(Date.now() - 1000).toISOString() });
  await writeFile(path.join(dir, 'outside.txt'), 'outside the client folder');
  await symlink(path.join(dir, 'outside.txt'), path.join(dir, 'clients', 'acme', 'files', 'link.png'));
  portal = createPortal({ dataDir: dir, secret: SECRET, now: () => clock });
  await new Promise((r) => portal.server.listen(0, '127.0.0.1', r));
  host = `127.0.0.1:${portal.server.address().port}`;
  base = `http://${host}`;
});

after(async () => {
  portal.server.close();
  await rm(dir, { recursive: true, force: true });
});

// A same-origin form POST, like the browser does it.
function post(p, body, headers = {}) {
  return fetch(base + p, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: base, ...headers },
    body: new URLSearchParams(body).toString(),
  });
}

async function login(slug, password) {
  const res = await post(`/c/${slug}/login`, { password });
  const set = res.headers.get('set-cookie');
  return { res, cookie: set ? set.split(';')[0] : null, set };
}

test('password hash: verifies the right password, rejects others, salts differ', async () => {
  const h = hashPassword('correct horse');
  assert.match(h, /^scrypt\$\d+\$\d+\$\d+\$/);
  assert.equal(await verifyPassword('correct horse', h), true);
  assert.equal(await verifyPassword('wrong', h), false);
  assert.equal(await verifyPassword('', h), false);
  assert.equal(await verifyPassword('x', 'garbage'), false);
  assert.notEqual(h, hashPassword('correct horse'));
  assert.ok(!h.includes('correct horse'));
});

test('session token: valid, tampered, wrong slug, wrong secret, expired, password changed', () => {
  const tag = passwordTag('hash-a');
  const t0 = 1_000_000;
  const token = signSession(SECRET, { slug: 'acme', tag }, t0);
  assert.equal(verifySession(SECRET, token, { slug: 'acme', tag }, t0 + 1000), true);
  assert.equal(verifySession(SECRET, token, { slug: 'globex', tag }, t0 + 1000), false);
  assert.equal(verifySession('other-secret', token, { slug: 'acme', tag }, t0 + 1000), false);
  assert.equal(verifySession(SECRET, token, { slug: 'acme', tag: passwordTag('hash-b') }, t0 + 1000), false);
  const [body, sig] = token.split('.');
  const forged = Buffer.from(JSON.stringify({ s: 'globex', t: tag, e: t0 + 1e9 })).toString('base64url');
  assert.equal(verifySession(SECRET, `${forged}.${sig}`, { slug: 'globex', tag }, t0), false);
  assert.equal(verifySession(SECRET, `${body}.${sig}x`, { slug: 'acme', tag }, t0), false);
  assert.equal(verifySession(SECRET, undefined, { slug: 'acme', tag }, t0), false);
  const week = 7 * 24 * 3600 * 1000;
  assert.equal(verifySession(SECRET, token, { slug: 'acme', tag }, t0 + week - 1), true);
  assert.equal(verifySession(SECRET, token, { slug: 'acme', tag }, t0 + week + 1), false);
});

test('rate limiter: blocks after 5 failures, per key, frees after the window, reset clears', () => {
  const rl = new RateLimiter({ max: 5, windowMs: 1000 });
  for (let i = 0; i < 4; i++) rl.fail('a', 100);
  assert.equal(rl.isBlocked('a', 100), false);
  rl.fail('a', 100);
  assert.equal(rl.isBlocked('a', 100), true);
  assert.equal(rl.isBlocked('b', 100), false);
  assert.equal(rl.isBlocked('a', 1101), false);
  rl.fail('b', 0); rl.reset('b');
  assert.equal(rl.hits.has('b'), false);
});

test('parseRange', () => {
  assert.deepEqual(parseRange('bytes=0-99', 1000), { start: 0, end: 99 });
  assert.deepEqual(parseRange('bytes=900-', 1000), { start: 900, end: 999 });
  assert.deepEqual(parseRange('bytes=-100', 1000), { start: 900, end: 999 });
  assert.deepEqual(parseRange('bytes=500-5000', 1000), { start: 500, end: 999 });
  assert.equal(parseRange('bytes=1000-', 1000), 'bad');
  assert.equal(parseRange('bytes=5-2', 1000), null);
  assert.equal(parseRange('bytes=0-1,5-6', 1000), null);
  assert.equal(parseRange(undefined, 1000), null);
});

test('login page for known and unknown slugs looks the same', async () => {
  const a = await fetch(`${base}/c/acme`);
  const b = await fetch(`${base}/c/nobody`);
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  const [ta, tb] = [await a.text(), await b.text()];
  assert.equal(ta.replace(/acme/g, 'X'), tb.replace(/nobody/g, 'X'));
  assert.ok(!ta.includes('Title of acme'));
});

test('security headers on pages', async () => {
  const res = await fetch(`${base}/c/acme`);
  assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  const csp = res.headers.get('content-security-policy');
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval/);
});

test('wrong password and unknown slug give the same answer', async () => {
  const wrong = await post('/c/acme/login', { password: 'nope' });
  const unknown = await post('/c/nobody/login', { password: 'nope' });
  assert.equal(wrong.status, 401);
  assert.equal(unknown.status, 401);
  assert.equal(wrong.headers.get('set-cookie'), null);
  const [a, b] = [await wrong.text(), await unknown.text()];
  assert.equal(a.replace(/acme/g, 'X'), b.replace(/nobody/g, 'X'));
});

test('login sets a scoped, HttpOnly session cookie and opens the client page', async () => {
  const { res, cookie, set } = await login('acme', 'acme-pass');
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/c/acme');
  assert.match(set, /Path=\/c\/acme(;|$)/);
  assert.match(set, /HttpOnly/);
  assert.match(set, /SameSite=Lax/);
  assert.match(set, /Max-Age=604800/);
  assert.doesNotMatch(set, /Secure/, 'localhost dev is not Secure');
  const page = await fetch(`${base}/c/acme`, { headers: { Cookie: cookie } });
  const html = await page.text();
  assert.match(html, /Title of acme/);
  assert.match(html, /deck\.pdf/);
  assert.match(html, /A &lt;b&gt;note&lt;\/b&gt;/, 'note is escaped');
  assert.doesNotMatch(html, /hidden\.png|link\.png/);
});

test('cookie is Secure when the host is not localhost', async () => {
  const res = await post('/c/acme/login', { password: 'acme-pass' }, { Host: 'maxshakurov.com', Origin: 'https://maxshakurov.com' }).catch(() => null);
  // fetch cannot override Host; check through a raw request instead
  assert.ok(res === null || res.status === 303 || res.status === 403);
  const http = await import('node:http');
  const set = await new Promise((resolve, reject) => {
    const body = 'password=acme-pass';
    const req = http.request({ host: '127.0.0.1', port: portal.server.address().port, path: '/c/acme/login', method: 'POST', headers: { Host: 'maxshakurov.com', Origin: 'https://maxshakurov.com', 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': body.length } }, (r) => { r.resume(); resolve(r.headers['set-cookie']?.[0]); });
    req.on('error', reject); req.end(body);
  });
  assert.match(set, /; Secure/);
});

test('a session for one client does not open another', async () => {
  const { cookie } = await login('acme', 'acme-pass');
  // the acme cookie replayed against globex: wrong cookie name and wrong path...
  const page = await fetch(`${base}/c/globex`, { headers: { Cookie: cookie } });
  assert.doesNotMatch(await page.text(), /Title of globex/);
  const file = await fetch(`${base}/c/globex/f/deck.pdf`, { headers: { Cookie: cookie } });
  assert.equal(file.status, 401);
  // ...and even with the token put under globex's own cookie name
  const token = cookie.split('=')[1];
  const forged = await fetch(`${base}/c/globex/f/deck.pdf`, { headers: { Cookie: `portal_globex=${token}` } });
  assert.equal(forged.status, 401);
  const forgedPage = await fetch(`${base}/c/globex`, { headers: { Cookie: `portal_globex=${token}` } });
  assert.doesNotMatch(await forgedPage.text(), /Title of globex/);
  // and the acme password does not open globex
  const bad = await post('/c/globex/login', { password: 'acme-pass' });
  assert.equal(bad.status, 401);
});

test('files need a session; viewing, download disposition, types', async () => {
  const anon = await fetch(`${base}/c/acme/f/deck.pdf`);
  assert.equal(anon.status, 401);
  const { cookie } = await login('acme', 'acme-pass');
  const h = { Cookie: cookie };
  const view = await fetch(`${base}/c/acme/f/deck.pdf`, { headers: h });
  assert.equal(view.status, 200);
  assert.equal(await view.text(), '%PDF acme deck');
  assert.equal(view.headers.get('content-type'), 'application/pdf');
  assert.match(view.headers.get('content-disposition'), /^inline/);
  assert.equal(view.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(view.headers.get('cache-control'), 'no-store');
  const dl = await fetch(`${base}/c/acme/f/deck.pdf?download=1`, { headers: h });
  assert.match(dl.headers.get('content-disposition'), /^attachment; filename\*=UTF-8''deck\.pdf/);
  await dl.arrayBuffer();
  const pptx = await fetch(`${base}/c/acme/f/notes.pptx`, { headers: h });
  assert.match(pptx.headers.get('content-disposition'), /^attachment/, 'non-viewable types always download');
  await pptx.arrayBuffer();
  const missing = await fetch(`${base}/c/acme/f/nothing.pdf`, { headers: h });
  assert.equal(missing.status, 404);
});

test('path traversal, dotfiles and symlinks are refused', async () => {
  const { cookie } = await login('acme', 'acme-pass');
  const h = { Cookie: cookie };
  const attempts = [
    '..%2Fclient.json', '%2e%2e%2fclient.json', '..%5Cclient.json',
    '.hidden.png', '%2ehidden.png', 'link.png', '..%2F..%2Fglobex%2Fclient.json', 'deck.pdf%00.png', '%2Fetc%2Fpasswd',
  ];
  for (const a of attempts) {
    const res = await fetch(`${base}/c/acme/f/${a}`, { headers: h });
    assert.ok([400, 404].includes(res.status), `${a} -> ${res.status}`);
    assert.doesNotMatch(await res.text(), /passwordHash|outside the client|secret/);
  }
  // fetch() tidies "../" away, so send the raw paths ourselves
  const http = await import('node:http');
  const rawGet = (p) => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: portal.server.address().port, path: p, headers: h }, (r) => {
      let body = ''; r.on('data', (d) => { body += d; }); r.on('end', () => resolve({ status: r.statusCode, body }));
    }).on('error', reject);
  });
  for (const p of ['/c/acme/f/../globex/client.json', '/c/acme/f/../client.json', '/c/acme/f/..%2f..%2fglobex%2fclient.json']) {
    const r = await rawGet(p);
    assert.doesNotMatch(r.body, /passwordHash|Title of/, p);
    assert.notEqual(r.status, 200, p);
  }
  const slug = await fetch(`${base}/c/..%2Fglobex/f/deck.pdf`, { headers: h });
  assert.equal(slug.status, 404);
  assert.equal((await fetch(`${base}/c/.%2e`, { headers: h })).status, 404);
});

test('Range requests: partial, open-ended, suffix, unsatisfiable', async () => {
  const { cookie } = await login('acme', 'acme-pass');
  const h = { Cookie: cookie };
  const get = (range) => fetch(`${base}/c/acme/f/clip.mp4`, { headers: { ...h, ...(range && { Range: range }) } });

  const full = await get();
  assert.equal(full.status, 200);
  assert.equal(full.headers.get('accept-ranges'), 'bytes');
  assert.equal(full.headers.get('content-length'), '1000');
  assert.equal(full.headers.get('content-type'), 'video/mp4');
  assert.equal((await full.arrayBuffer()).byteLength, 1000);

  const a = await get('bytes=10-19');
  assert.equal(a.status, 206);
  assert.equal(a.headers.get('content-range'), 'bytes 10-19/1000');
  assert.equal(a.headers.get('content-length'), '10');
  assert.deepEqual(Buffer.from(await a.arrayBuffer()), VIDEO.subarray(10, 20));

  const b = await get('bytes=990-');
  assert.equal(b.status, 206);
  assert.equal(b.headers.get('content-range'), 'bytes 990-999/1000');
  assert.deepEqual(Buffer.from(await b.arrayBuffer()), VIDEO.subarray(990));

  const c = await get('bytes=-5');
  assert.equal(c.status, 206);
  assert.deepEqual(Buffer.from(await c.arrayBuffer()), VIDEO.subarray(995));

  const d = await get('bytes=5000-');
  assert.equal(d.status, 416);
  assert.equal(d.headers.get('content-range'), 'bytes */1000');
  await d.arrayBuffer();

  const anon = await fetch(`${base}/c/acme/f/clip.mp4`, { headers: { Range: 'bytes=0-9' } });
  assert.equal(anon.status, 401);
});

test('expired client: message on page, login and files; fresh sessions do not help', async () => {
  const page = await fetch(`${base}/c/old`);
  assert.equal(page.status, 410);
  assert.match(await page.text(), /This link has expired — contact Max/);
  const res = await post('/c/old/login', { password: 'old-pass' });
  assert.equal(res.status, 410);
  assert.equal(res.headers.get('set-cookie'), null);
  // a valid token for an expired client is refused too
  const c = await portal.store.getClient('old');
  const token = signSession(SECRET, { slug: 'old', tag: passwordTag(c.passwordHash) }, clock);
  const file = await fetch(`${base}/c/old/f/deck.pdf`, { headers: { Cookie: `portal_old=${token}` } });
  assert.equal(file.status, 410);
  assert.match(await file.text(), /expired/);
});

test('session expires after 7 days', async () => {
  const { cookie } = await login('acme', 'acme-pass');
  const ok = await fetch(`${base}/c/acme/f/deck.pdf`, { headers: { Cookie: cookie } });
  assert.equal(ok.status, 200);
  await ok.arrayBuffer();
  clock += 7 * 24 * 3600 * 1000 + 5000;
  const late = await fetch(`${base}/c/acme/f/deck.pdf`, { headers: { Cookie: cookie } });
  assert.equal(late.status, 401);
  clock = Date.now();
});

test('rate limit: 5 failures per IP+slug, then even the right password waits', async () => {
  for (let i = 0; i < 5; i++) assert.equal((await post('/c/initech/login', { password: 'bad' + i })).status, 401);
  const blocked = await post('/c/initech/login', { password: 'initech-pass' });
  assert.equal(blocked.status, 429);
  assert.equal(blocked.headers.get('set-cookie'), null);
  // another slug is a separate counter
  assert.equal((await post('/c/acme/login', { password: 'acme-pass' })).status, 303);
  // the same limit applies to slugs that do not exist, so it tells nothing
  for (let i = 0; i < 5; i++) assert.equal((await post('/c/ghost/login', { password: 'x' })).status, 401);
  assert.equal((await post('/c/ghost/login', { password: 'x' })).status, 429);
  // the window passes
  clock += 16 * 60 * 1000;
  assert.equal((await post('/c/initech/login', { password: 'initech-pass' })).status, 303);
  clock = Date.now();
});

test('rate limit: 10 parallel wrong tries get at most 5 x 401, the rest 429', async () => {
  const res = await Promise.all(Array.from({ length: 10 }, (_, i) => post('/c/acme/login', { password: 'par' + i }, { 'X-Test': String(i) })));
  const codes = res.map((r) => r.status);
  assert.ok(codes.filter((c) => c === 401).length <= 5, codes.join());
  assert.equal(codes.filter((c) => c === 429).length, 10 - codes.filter((c) => c === 401).length);
  assert.equal((await post('/c/acme/login', { password: 'acme-pass' })).status, 429);
  clock += 16 * 60 * 1000;
  assert.equal((await post('/c/acme/login', { password: 'acme-pass' })).status, 303);
  clock = Date.now();
});

test('CSRF: cross-origin and origin-less login/logout are refused', async () => {
  const cross = await post('/c/acme/login', { password: 'acme-pass' }, { Origin: 'https://evil.example' });
  assert.equal(cross.status, 403);
  const none = await fetch(`${base}/c/acme/login`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'password=acme-pass' });
  assert.equal(none.status, 403);
  const crossSite = await fetch(`${base}/c/acme/login`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Sec-Fetch-Site': 'cross-site' }, body: 'password=acme-pass' });
  assert.equal(crossSite.status, 403);
  const out = await post('/c/acme/logout', {}, { Origin: 'https://evil.example' });
  assert.equal(out.status, 403);
});

test('logout clears the cookie', async () => {
  const res = await post('/c/acme/logout', {});
  assert.equal(res.status, 303);
  assert.match(res.headers.get('set-cookie'), /Max-Age=0/);
  assert.match(res.headers.get('set-cookie'), /Path=\/c\/acme/);
});

test('access log: login ok/failed and file view/download, JSON lines in the client folder', async () => {
  const logPath = path.join(dir, 'clients', 'acme', 'access.log');
  await rm(logPath, { force: true });
  await post('/c/acme/login', { password: 'wrong-again' });
  const { cookie } = await login('acme', 'acme-pass');
  await (await fetch(`${base}/c/acme/f/deck.pdf`, { headers: { Cookie: cookie } })).arrayBuffer();
  await (await fetch(`${base}/c/acme/f/deck.pdf?download=1`, { headers: { Cookie: cookie } })).arrayBuffer();
  await new Promise((r) => setTimeout(r, 100));
  const lines = (await readFile(logPath, 'utf8')).trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(lines.map((l) => l.event), ['login_failed', 'login_ok', 'file_view', 'file_download']);
  assert.ok(lines.every((l) => l.t && l.ip));
  assert.equal(lines[2].file, 'deck.pdf');
  assert.ok(!JSON.stringify(lines).includes('acme-pass'));
});

test('static assets are served; unknown paths 404; other methods refused', async () => {
  assert.equal((await fetch(`${base}/c/_static/portal.css`)).status, 200);
  assert.equal((await fetch(`${base}/c/_static/..%2Flib%2Fauth.mjs`)).status, 404);
  assert.equal((await fetch(`${base}/c/_static/auth.mjs`)).status, 404);
  assert.equal((await fetch(`${base}/`)).status, 404);
  assert.equal((await fetch(`${base}/c/acme`, { method: 'DELETE' })).status, 405);
});

test('login page: saved greeting for the client, the link name wins, other clients stay on Welcome', async () => {
  const cj = path.join(dir, 'clients', 'acme', 'client.json');
  const data = JSON.parse(await readFile(cj, 'utf8'));
  await writeFile(cj, JSON.stringify({ ...data, greeting: 'Morya' }));
  assert.match(await (await fetch(`${base}/c/acme`)).text(), /<h1>Hi, Morya\.<\/h1>/);
  assert.match(await (await fetch(`${base}/c/acme?hi=Dana`)).text(), /<h1>Hi, Dana\.<\/h1>/);
  assert.match(await (await fetch(`${base}/c/nosuchclient`)).text(), /<h1>Welcome\.<\/h1>/);
  await writeFile(cj, JSON.stringify({ ...data, greeting: '<b>x</b>' })); // not a name: ignored
  assert.match(await (await fetch(`${base}/c/acme`)).text(), /<h1>Welcome\.<\/h1>/);
  await writeFile(cj, JSON.stringify(data));
});

test('presentation page: bar + framed deck, bridge only in the inline copy, session required', async () => {
  const c = path.join(dir, 'clients', 'acme', 'files');
  await writeFile(path.join(c, 'Bridge deck.html'), '<!DOCTYPE html><html><body><p>x</p><script>1</script></body></html>');
  const name = encodeURIComponent('Bridge deck.html');
  const anon = await fetch(`${base}/c/acme/deck/${name}`);
  assert.equal(anon.status, 401);
  const { cookie } = await login('acme', 'acme-pass');
  const res = await fetch(`${base}/c/acme/deck/${name}`, { headers: { cookie } });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-security-policy'), /frame-src 'self'/);
  assert.match(res.headers.get('content-security-policy'), /script-src 'self'/);
  const html = await res.text();
  assert.match(html, /class="deckbar"/);
  assert.match(html, /Back to files/);
  assert.match(html, /href="\/c\/acme"/); // back to the client page
  assert.match(html, /<iframe id="deck"[^>]*src="\/c\/acme\/f\/Bridge%20deck\.html"/);
  assert.match(html, /\/c\/_static\/deck\.js/);
  // not a deck / no such file: not found
  assert.equal((await fetch(`${base}/c/acme/deck/${encodeURIComponent('deck.pdf')}`, { headers: { cookie } })).status, 404);
  assert.equal((await fetch(`${base}/c/acme/deck/nope.html`, { headers: { cookie } })).status, 404);
  // the inline copy gets the small bridge, the download is the file as it is
  const inline = await (await fetch(`${base}/c/acme/f/${name}`, { headers: { cookie } })).text();
  assert.match(inline, /portalDeck:true/);
  assert.ok(inline.indexOf('portalDeck') < inline.lastIndexOf('</body>'));
  const dl = await (await fetch(`${base}/c/acme/f/${name}?download=1`, { headers: { cookie } })).text();
  assert.doesNotMatch(dl, /portalDeck/);
  const js = await fetch(`${base}/c/_static/deck.js`);
  assert.equal(js.status, 200);
});

test('HTML deck: own sandboxed CSP, needs a session, cover is hidden from the list but served', async () => {
  const c = path.join(dir, 'clients', 'acme', 'files');
  await writeFile(path.join(c, 'My deck.html'), '<!DOCTYPE html><script>1</script>');
  await writeFile(path.join(c, 'My deck.cover.png'), 'png');
  const { cookie } = await login('acme', 'acme-pass');
  const deny = await fetch(`${base}/c/acme/f/${encodeURIComponent('My deck.html')}`);
  assert.equal(deny.status, 401);

  const res = await fetch(`${base}/c/acme/f/${encodeURIComponent('My deck.html')}`, { headers: { cookie } });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /^text\/html/);
  const csp = res.headers.get('content-security-policy');
  assert.match(csp, /sandbox allow-scripts/);
  assert.match(csp, /connect-src 'none'/);
  assert.match(csp, /form-action 'none'/);
  assert.match(csp, /frame-ancestors 'self'/);
  assert.doesNotMatch(csp, /allow-same-origin/);
  assert.doesNotMatch(csp, /https?:/);
  assert.match(res.headers.get('content-disposition'), /^inline/);

  const cover = await fetch(`${base}/c/acme/f/${encodeURIComponent('My deck.cover.png')}`, { headers: { cookie } });
  assert.equal(cover.status, 200);
  const page = await (await fetch(`${base}/c/acme`, { headers: { cookie } })).text();
  assert.match(page, /class="presentation"/);
  assert.match(page, /My%20deck\.cover\.png/); // used as the cover image
  assert.doesNotMatch(page, /data-name="My deck\.cover\.png"/); // but not listed as a file
  assert.match(page, /href="\/c\/acme\/deck\/My%20deck\.html"[^>]*>Open presentation/); // a deck opens on the presentation page

  await writeFile(path.join(c, 'My deck.pdf'), '%PDF deck');
  const withPdf = await (await fetch(`${base}/c/acme`, { headers: { cookie } })).text();
  assert.match(withPdf, /Files \(\d+\)/); // the PDF is an ordinary file in the list
  assert.match(withPdf, /data-name="My deck\.pdf"/);
  assert.match(withPdf, /href="\/c\/acme\/f\/My%20deck\.pdf\?download=1"[^>]*>Download/);
  const pdf = await fetch(`${base}/c/acme/f/${encodeURIComponent('My deck.pdf')}?download=1`, { headers: { cookie } });
  assert.equal(pdf.status, 200);
  assert.match(pdf.headers.get('content-disposition'), /^attachment/);

  // deckTitle and note of client.json give the title and the details line of the deck
  const cj = path.join(dir, 'clients', 'acme', 'client.json');
  const data = JSON.parse(await readFile(cj, 'utf8'));
  await writeFile(cj, JSON.stringify({ ...data, deckTitle: 'Pitch deck', note: 'v1.0 · 12 slides' }));
  const titled = await (await fetch(`${base}/c/acme`, { headers: { cookie } })).text();
  assert.match(titled, /<h2>Pitch deck<\/h2>/);
  assert.match(titled, /<p class="meta">v1\.0 · 12 slides<\/p>/);
  await writeFile(cj, JSON.stringify(data));
});

test('login greeting: ?hi=Name is shown, escaped, kept through a failed try, same for unknown slugs', async () => {
  const known = await (await fetch(`${base}/c/acme?hi=Morya`)).text();
  const unknown = await (await fetch(`${base}/c/nobody-here?hi=Morya`)).text();
  assert.match(known, /<h1>Hi, Morya\.<\/h1>/);
  assert.equal(known.replace(/acme/g, 'x'), unknown.replace(/nobody-here/g, 'x')); // nothing reveals the client
  assert.match(known, /action="\/c\/acme\/login\?hi=Morya"/);
  const evil = await (await fetch(`${base}/c/acme?hi=${encodeURIComponent('<script>alert(1)</script>')}`)).text();
  assert.doesNotMatch(evil, /<script>alert/);
  assert.match(evil, /<h1>Welcome\.<\/h1>/);
  const bad = await post('/c/acme/login?hi=Morya', { password: 'nope' });
  assert.match(await bad.text(), /<h1>Hi, Morya\.<\/h1>/);
});

test('client page: no Files block when the presentation is the only file', () => {
  const client = { slug: 'solo', title: 'Solo', passwordHash: 'x' };
  const deck = { name: 'Deck.html', size: 10, kind: 'deck', ext: 'html', mime: 'text/html', inline: true };
  const only = clientPage(client, [deck]);
  assert.match(only, /class="presentation"/);
  assert.doesNotMatch(only, /class="files"/);
  const pdf = { name: 'Deck.pdf', size: 8_500_000, kind: 'pdf', ext: 'pdf', mime: 'application/pdf', inline: true };
  const both = clientPage(client, [deck, pdf]);
  assert.match(both, /Files \(1\)/);
  assert.match(both, /8\.1 MB/);
});
