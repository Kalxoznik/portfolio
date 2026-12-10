// Entry point: node client-portal/server.mjs
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPortal } from './lib/app.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const production = process.env.NODE_ENV === 'production';
const port = Number(process.env.PORT || 43200);
const dataDir = process.env.PORTAL_DATA || path.join(here, 'data');

let secret = process.env.PORTAL_SECRET;
if (!secret) {
  if (production) {
    console.error('PORTAL_SECRET is required when NODE_ENV=production.');
    process.exit(1);
  }
  secret = randomBytes(32).toString('hex');
  console.warn('PORTAL_SECRET not set: using a random one, sessions end when the server restarts.');
}

const { server } = createPortal({
  dataDir,
  secret,
  trustProxy: process.env.PORTAL_TRUST_PROXY === '1',
  allowedOrigins: (process.env.PORTAL_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean),
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Client portal on http://127.0.0.1:${port}/c/<slug>  (data: ${dataDir})`);
});
