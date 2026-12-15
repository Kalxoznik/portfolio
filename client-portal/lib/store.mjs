// Client data on disk: <dataDir>/clients/<slug>/{client.json, files/*, access.log}
import { readFile, readdir, lstat, appendFile } from 'node:fs/promises';
import path from 'node:path';

export const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
// No slashes, no control characters, no leading dot ("." and ".." included).
export const FILE_RE = /^[^/\\\x00-\x1f.][^/\\\x00-\x1f]{0,199}$/;

const TYPES = {
  pdf: ['application/pdf', 'pdf'],
  png: ['image/png', 'image'], jpg: ['image/jpeg', 'image'], jpeg: ['image/jpeg', 'image'],
  gif: ['image/gif', 'image'], webp: ['image/webp', 'image'], avif: ['image/avif', 'image'],
  svg: ['image/svg+xml', 'image'],
  mp4: ['video/mp4', 'video'], m4v: ['video/mp4', 'video'], webm: ['video/webm', 'video'],
  mov: ['video/quicktime', 'video'],
  zip: ['application/zip', 'file'],
  pptx: ['application/vnd.openxmlformats-officedocument.presentationml.presentation', 'file'],
  // A self-contained HTML deck (see scripts/bundle-deck.mjs). Served with its own CSP.
  html: ['text/html; charset=utf-8', 'deck'], htm: ['text/html; charset=utf-8', 'deck'],
};
const COVER_EXT = ['png', 'jpg', 'jpeg', 'webp'];

export function fileType(name) {
  const ext = path.extname(name).slice(1).toLowerCase();
  const [mime, kind] = TYPES[ext] || ['application/octet-stream', 'file'];
  return { mime, kind, ext, inline: kind !== 'file' };
}

export class Store {
  constructor(dataDir) {
    this.dir = path.resolve(dataDir);
  }

  clientDir(slug) {
    if (!SLUG_RE.test(slug)) throw new Error('bad slug');
    return path.join(this.dir, 'clients', slug);
  }

  // The parsed client.json, or null when there is no such client.
  async getClient(slug) {
    if (!SLUG_RE.test(slug)) return null;
    try {
      const data = JSON.parse(await readFile(path.join(this.clientDir(slug), 'client.json'), 'utf8'));
      if (!data || typeof data.passwordHash !== 'string') return null;
      return { title: '', note: '', expiresAt: null, files: [], ...data, slug };
    } catch {
      return null;
    }
  }

  static isExpired(client, now = Date.now()) {
    if (client.revokedAt) return true; // client:revoke, treated like an expired link
    if (!client.expiresAt) return false;
    const t = Date.parse(client.expiresAt);
    return Number.isNaN(t) || t <= now; // an unreadable date fails closed
  }

  // Regular files in files/ only (no dotfiles, no symlinks), in the client's
  // own order first, then alphabetical.
  // `<deck name>.cover.png|jpg|webp` next to `<deck name>.html` is the deck's cover:
  // it is attached to the deck as `cover` and left out of the list (unless includeCovers).
  // Likewise `<deck name>.pdf` becomes the deck's `pdf` (its Download).
  async listFiles(client, { includeCovers = false } = {}) {
    const dir = path.join(this.clientDir(client.slug), 'files');
    let names;
    try { names = await readdir(dir); } catch { return []; }
    const out = [];
    for (const name of names) {
      if (!FILE_RE.test(name)) continue;
      const st = await lstat(path.join(dir, name)).catch(() => null);
      if (!st || !st.isFile()) continue;
      out.push({ name, size: st.size, ...fileType(name) });
    }
    if (!includeCovers) {
      const names = new Set(out.map((f) => f.name));
      const hidden = new Set();
      for (const deck of out.filter((f) => f.kind === 'deck')) {
        const base = deck.name.slice(0, deck.name.length - deck.ext.length - 1);
        const cover = COVER_EXT.map((e) => `${base}.cover.${e}`).find((n) => names.has(n));
        if (cover) { deck.cover = cover; hidden.add(cover); }
        const pdf = `${base}.pdf`; // the deck's PDF version: what its Download button gives
        if (names.has(pdf)) { deck.pdf = pdf; hidden.add(pdf); }
      }
      for (let i = out.length - 1; i >= 0; i--) if (hidden.has(out[i].name)) out.splice(i, 1);
    }
    const order = Array.isArray(client.files) ? client.files : [];
    const rank = (n) => { const i = order.indexOf(n); return i < 0 ? order.length : i; };
    return out.sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));
  }

  // The file's path and type, only if the name is really listed in files/.
  async resolveFile(client, name) {
    if (!FILE_RE.test(name)) return null;
    const file = (await this.listFiles(client, { includeCovers: true })).find((f) => f.name === name);
    if (!file) return null;
    return { ...file, path: path.join(this.clientDir(client.slug), 'files', name) };
  }

  async log(slug, event) {
    try {
      const line = JSON.stringify({ t: new Date().toISOString(), ...event }) + '\n';
      await appendFile(path.join(this.clientDir(slug), 'access.log'), line);
    } catch { /* logging must never break a request */ }
  }
}
