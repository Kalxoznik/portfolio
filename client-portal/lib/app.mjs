// The HTTP app: routes, sessions, headers, file streaming with Range.
import http from 'node:http';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyPassword, fakeVerify, passwordTag, signSession, verifySession, SESSION_TTL_MS } from './auth.mjs';
import { RateLimiter } from './rate-limit.mjs';
import { Store, SLUG_RE } from './store.mjs';
import { loginPage, clientPage, deckPage, expiredPage, messagePage, greetingFrom } from './pages.mjs';

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const STATIC = {
  'portal.css': 'text/css; charset=utf-8',
  'portal.js': 'text/javascript; charset=utf-8',
  'theme.js': 'text/javascript; charset=utf-8',
  'deck.js': 'text/javascript; charset=utf-8',
  'roll.js': 'text/javascript; charset=utf-8',
};

// Added to a deck when it is shown in the portal's frame. It reports the slide number to the page
// around it and takes next/previous from it; the deck itself stays sandboxed and unchanged on disk.
const DECK_BRIDGE = `<script>(function(){var P=window.parent;if(!P||P===window||!window.deck)return;
function post(){try{P.postMessage({portalDeck:true,slide:window.deck.current(),total:document.querySelectorAll('.slide').length},'*');}catch(e){}}
document.addEventListener('deck:slide',post);post();
window.addEventListener('message',function(e){if(e.source!==P||!e.data)return;var g=e.data.portalDeckGo;
if(g==='next')window.deck.next();else if(g==='prev')window.deck.prev();else if(typeof g==='number')window.deck.show(g);});
})();</script>`;

const PAGE_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com",
  "img-src 'self' data:",
  "media-src 'self'",
  "frame-src 'self'",
  "connect-src 'none'",
  "form-action 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');
// Served files: no scripts, ever. PDFs get only frame-ancestors, because
// Chrome's PDF viewer does not run under a restrictive default-src.
const FILE_CSP = "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'";
const PDF_CSP = "frame-ancestors 'self'";
// A deck is one HTML file with its own inline script, style, fonts and images. It runs
// in an opaque origin (CSP sandbox: no cookies, no storage, no access to the portal),
// cannot reach the network or submit forms, and may only be framed by the portal.
const DECK_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data:",
  "font-src data:",
  "media-src data:",
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
  'sandbox allow-scripts',
  "frame-ancestors 'self'",
].join('; ');

const BASE_HEADERS = {
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
};

const isLocalHost = (host = '') => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host);

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

// Parses one "bytes=a-b" range. null = no usable range (serve it all: absent,
// malformed or multi-range), 'bad' = unsatisfiable (416).
export function parseRange(header, size) {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === '' && m[2] === '')) return null;
  let start, end;
  if (m[1] === '') { // suffix: the last n bytes
    const n = Number(m[2]);
    if (n === 0) return 'bad';
    start = Math.max(0, size - n);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (m[1] !== '' && m[2] !== '' && Number(m[1]) > Number(m[2])) return null; // reversed: ignore the header
  if (start >= size || start > end) return 'bad';
  return { start, end };
}

export function createPortal({
  dataDir,
  secret,
  trustProxy = false,
  allowedOrigins = [],
  limiter = new RateLimiter({ max: 5, windowMs: 15 * 60 * 1000 }),
  now = () => Date.now(),
}) {
  if (!secret) throw new Error('PORTAL_SECRET is required');
  const store = new Store(dataDir);

  function clientIp(req) {
    if (trustProxy) {
      const xff = String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean);
      if (xff.length) return xff[xff.length - 1]; // the one our own proxy appended
    }
    return req.socket.remoteAddress || 'unknown';
  }

  function send(res, status, body, headers = {}) {
    res.writeHead(status, { ...BASE_HEADERS, ...headers });
    res.end(body);
  }

  function sendPage(res, status, html, extra = {}) {
    send(res, status, html, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': PAGE_CSP,
      ...extra,
    });
  }

  const cookieName = (slug) => `portal_${slug.replace(/-/g, '_')}`;

  function cookie(req, slug, value, maxAgeSec) {
    const parts = [`${cookieName(slug)}=${value}`, `Path=/c/${slug}`, 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSec}`];
    if (!isLocalHost(req.headers.host)) parts.push('Secure');
    return parts.join('; ');
  }

  // The client record when this request carries a valid session for `slug`.
  async function sessionClient(req, slug) {
    const client = await store.getClient(slug);
    if (!client) return null;
    const token = parseCookies(req.headers.cookie)[cookieName(slug)];
    const ok = verifySession(secret, token, { slug, tag: passwordTag(client.passwordHash) }, now());
    return ok ? client : null;
  }

  function sameOrigin(req) {
    const host = req.headers.host;
    const matches = (value) => {
      try {
        const u = new URL(value);
        return u.host === host || allowedOrigins.includes(u.origin);
      } catch { return false; }
    };
    if (req.headers.origin && req.headers.origin !== 'null') return matches(req.headers.origin);
    const site = req.headers['sec-fetch-site'];
    if (site) return site === 'same-origin';
    if (req.headers.referer) return matches(req.headers.referer);
    return false;
  }

  async function readForm(req, limit = 4096) {
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > limit) throw Object.assign(new Error('too large'), { status: 413 });
      chunks.push(chunk);
    }
    return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
  }

  async function serveStatic(res, name) {
    const type = STATIC[name];
    if (!type) return send(res, 404, 'Not found', { 'Content-Type': 'text/plain' });
    const body = await readFile(path.join(PUBLIC_DIR, name));
    send(res, 200, body, { 'Content-Type': type, 'Cache-Control': 'public, max-age=300' });
  }

  // The name on the login page: from the link (?hi=Name), else the one saved for this client (client:set --greeting).
  const storedGreeting = (c) => (c && c.greeting ? greetingFrom(new URLSearchParams({ hi: c.greeting })) : '');

  async function login(req, res, slug, query) {
    const greeting = greetingFrom(query) || storedGreeting(await store.getClient(slug));
    if (!sameOrigin(req)) return send(res, 403, 'Forbidden', { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
    const ip = clientIp(req);
    const key = `${ip}|${slug}`;
    if (limiter.isBlocked(key, now())) {
      return sendPage(res, 429, loginPage(slug, 'Too many attempts. Try again in a few minutes.', greeting), { 'Retry-After': '900' });
    }
    // Count the try now, before any await, so parallel tries cannot all pass
    // the check above. A correct password resets the counter below.
    limiter.fail(key, now());
    let form;
    try { form = await readForm(req); } catch (e) { return send(res, e.status || 400, 'Bad request', { 'Content-Type': 'text/plain' }); }
    const password = form.get('password') || '';

    const client = await store.getClient(slug);
    if (client && Store.isExpired(client, now())) return sendPage(res, 410, expiredPage());

    const ok = client ? await verifyPassword(password, client.passwordHash) : await fakeVerify(password);
    if (!ok) {
      if (client) await store.log(slug, { event: 'login_failed', ip });
      // One message for "no such client" and "wrong password".
      return sendPage(res, 401, loginPage(slug, "That password didn't work.", greeting));
    }
    limiter.reset(key);
    await store.log(slug, { event: 'login_ok', ip });
    const token = signSession(secret, { slug, tag: passwordTag(client.passwordHash) }, now());
    send(res, 303, '', {
      Location: `/c/${slug}`,
      'Cache-Control': 'no-store',
      'Set-Cookie': cookie(req, slug, token, SESSION_TTL_MS / 1000),
    });
  }

  async function logout(req, res, slug) {
    if (!sameOrigin(req)) return send(res, 403, 'Forbidden', { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
    send(res, 303, '', { Location: `/c/${slug}`, 'Cache-Control': 'no-store', 'Set-Cookie': cookie(req, slug, '', 0) });
  }

  async function clientHome(req, res, slug, query) {
    const client = await sessionClient(req, slug);
    if (!client) {
      const known = await store.getClient(slug);
      if (known && Store.isExpired(known, now())) return sendPage(res, 410, expiredPage());
      return sendPage(res, 200, loginPage(slug, '', greetingFrom(query) || storedGreeting(known)));
    }
    if (Store.isExpired(client, now())) return sendPage(res, 410, expiredPage());
    sendPage(res, 200, clientPage(client, await store.listFiles(client)));
  }

  async function deckView(req, res, slug, name) {
    const client = await sessionClient(req, slug);
    if (!client) return send(res, 401, 'Not allowed', { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
    if (Store.isExpired(client, now())) return sendPage(res, 410, expiredPage());
    const file = await store.resolveFile(client, name);
    if (!file || file.kind !== 'deck') return send(res, 404, 'Not found', { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
    sendPage(res, 200, deckPage(client, file));
  }

  async function serveFile(req, res, slug, name, query) {
    const deny = () => send(res, 401, 'Not allowed', { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
    const client = await sessionClient(req, slug);
    if (!client) return deny();
    if (Store.isExpired(client, now())) return sendPage(res, 410, expiredPage());
    const file = await store.resolveFile(client, name);
    if (!file) return send(res, 404, 'Not found', { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });

    if (file.kind === 'deck' && query.get('download') !== '1' && file.inline) {
      let html = await readFile(file.path, 'utf8');
      const at = html.toLowerCase().lastIndexOf('</body>');
      if (at !== -1) html = html.slice(0, at) + DECK_BRIDGE + html.slice(at);
      const body = Buffer.from(html);
      store.log(slug, { event: 'file_view', ip: clientIp(req), file: name });
      return send(res, 200, body, {
        'Content-Type': file.mime, 'Cache-Control': 'no-store', 'Content-Security-Policy': DECK_CSP,
        'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())}`,
        'Content-Length': body.length,
      });
    }
    const size = (await stat(file.path)).size;
    const range = parseRange(req.headers.range, size);
    const headers = {
      'Content-Type': file.mime,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': file.kind === 'pdf' ? PDF_CSP : file.kind === 'deck' ? DECK_CSP : FILE_CSP,
    };
    const download = query.get('download') === '1' || !file.inline;
    headers['Content-Disposition'] = `${download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())}`;

    if (range === 'bad') {
      return send(res, 416, '', { ...headers, 'Content-Range': `bytes */${size}`, 'Content-Length': 0 });
    }
    const { start, end } = range || { start: 0, end: size - 1 };
    if (!range || start === 0) { // a seek is not a new view
      store.log(slug, { event: download ? 'file_download' : 'file_view', ip: clientIp(req), file: name });
    }
    if (range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    headers['Content-Length'] = size === 0 ? 0 : end - start + 1;
    res.writeHead(range ? 206 : 200, { ...BASE_HEADERS, ...headers });
    if (size === 0) return res.end();
    createReadStream(file.path, { start, end }).on('error', () => res.destroy()).pipe(res);
  }

  async function route(req, res) {
    const url = new URL(req.url, 'http://portal.local');
    let segs;
    try { segs = url.pathname.split('/').filter(Boolean).map(decodeURIComponent); } catch { return send(res, 400, 'Bad request', { 'Content-Type': 'text/plain' }); }
    // segs: ['c', slug, ...]
    if (segs[0] !== 'c' || segs.length < 2) return send(res, 404, 'Not found', { 'Content-Type': 'text/plain' });

    if (segs[1] === '_static' && segs.length === 3 && req.method === 'GET') return serveStatic(res, segs[2]);

    const slug = segs[1];
    if (!SLUG_RE.test(slug)) return send(res, 404, 'Not found', { 'Content-Type': 'text/plain' });
    const rest = segs.slice(2);

    if (rest.length === 0) {
      if (req.method === 'GET') return clientHome(req, res, slug, url.searchParams);
      return send(res, 405, 'Method not allowed', { Allow: 'GET', 'Content-Type': 'text/plain' });
    }
    if (rest.length === 1 && rest[0] === 'login' && req.method === 'POST') return login(req, res, slug, url.searchParams);
    if (rest.length === 1 && rest[0] === 'logout' && req.method === 'POST') return logout(req, res, slug);
    if (rest.length === 2 && rest[0] === 'f' && req.method === 'GET') return serveFile(req, res, slug, rest[1], url.searchParams);
    if (rest.length === 2 && rest[0] === 'deck' && req.method === 'GET') return deckView(req, res, slug, rest[1]);
    return send(res, 404, 'Not found', { 'Content-Type': 'text/plain' });
  }

  const server = http.createServer((req, res) => {
    route(req, res).catch((err) => {
      console.error(err);
      if (!res.headersSent) sendPage(res, 500, messagePage('Something went wrong', 'Please try again later.'));
      else res.destroy();
    });
  });
  return { server, store, limiter };
}
