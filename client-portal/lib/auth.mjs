// Password hashing (scrypt) and signed session tokens (HMAC-SHA256).
import { scrypt, scryptSync, randomBytes, createHmac, createHash, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
const N = 16384, R = 8, P = 1, KEYLEN = 64;

export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// "scrypt$N$r$p$salt$hash" (salt and hash base64url). Parameters travel with
// the hash, so they can be raised later without breaking old hashes.
export function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, KEYLEN, { N, r: R, p: P });
  return ['scrypt', N, R, P, salt.toString('base64url'), hash.toString('base64url')].join('$');
}

export async function verifyPassword(password, stored) {
  if (typeof password !== 'string' || typeof stored !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [n, r, p] = parts.slice(1, 4).map(Number);
  if (![n, r, p].every(Number.isInteger)) return false;
  const salt = Buffer.from(parts[4], 'base64url');
  const expected = Buffer.from(parts[5], 'base64url');
  if (!expected.length) return false;
  try {
    const actual = await scryptAsync(password, salt, expected.length, { N: n, r, p, maxmem: 256 * n * r });
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

// Burns the same time as a real check, for slugs that do not exist.
const DUMMY_HASH = hashPassword('dummy-' + randomBytes(8).toString('hex'));
export async function fakeVerify(password) {
  await verifyPassword(password, DUMMY_HASH);
  return false;
}

// Changing a client's password changes this tag, which ends their sessions.
export function passwordTag(passwordHash) {
  return createHash('sha256').update(String(passwordHash)).digest('base64url').slice(0, 12);
}

function mac(secret, body) {
  return createHmac('sha256', secret).update(body).digest('base64url');
}

export function signSession(secret, { slug, tag }, now = Date.now(), ttl = SESSION_TTL_MS) {
  const body = Buffer.from(JSON.stringify({ s: slug, t: tag, e: now + ttl })).toString('base64url');
  return `${body}.${mac(secret, body)}`;
}

// True only for an untampered, unexpired token issued for this slug (and this
// password version).
export function verifySession(secret, token, { slug, tag }, now = Date.now()) {
  if (typeof token !== 'string' || token.length > 512) return false;
  const [body, sig, ...rest] = token.split('.');
  if (!body || !sig || rest.length) return false;
  const want = Buffer.from(mac(secret, body));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return false;
  let data;
  try { data = JSON.parse(Buffer.from(body, 'base64url').toString()); } catch { return false; }
  return !!data && data.s === slug && data.t === tag && Number.isFinite(data.e) && data.e > now;
}
