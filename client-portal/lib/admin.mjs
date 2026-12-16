// The "add client" side: everything the npm scripts do, on a data directory.
// No server needed; the service only reads what is written here.
import { mkdir, mkdtemp, readdir, readFile, writeFile, copyFile, lstat, rename, rm } from 'node:fs/promises';
import { randomInt } from 'node:crypto';
import path from 'node:path';
import { hashPassword } from './auth.mjs';
import { SLUG_RE, FILE_RE, Store } from './store.mjs';

export const RESERVED_SLUGS = new Set(['static', 'admin', 'api', 'login', 'logout', 'demo-admin']);

export const WORDS = `amber apple arrow aspen atlas autumn badge baker bamboo banjo barn basil beach bell berry birch bison
blossom bonfire breeze bridge bronze brook cabin cactus canal candle canyon carpet castle cedar cherry cliff clover cobalt
comet copper coral cotton crane crater crystal daisy dawn delta denim desert dolphin dragon dune eagle ember falcon feather
fern field finch fjord flame forest fox galaxy garden garnet ginger glacier granite grove harbor hazel heron hill honey
horizon iceberg indigo island ivory jade jasmine jungle kettle kite lagoon lantern lava lemon lilac linen lotus lunar maple
marble meadow melon meteor mint mirror moose moss mountain nectar nova oasis ocean olive onyx orchid otter oyster panda
paper pearl pebble pepper pine planet plum polar pond poppy prairie pumpkin quartz quill rabbit rain raven reef ribbon
river robin rocket saddle saffron sage sailor sand sapphire shadow silver sketch sky slate snow solar sparrow spruce star
stone storm summer sunset swan tango thistle thunder tiger timber topaz tulip tundra velvet violet walnut wave willow
window winter wolf yarrow zebra zephyr`.split(/\s+/);

// 4 random words and a 3-digit number: "river-amber-plum-tiger-482".
// About 38 bits; the service allows 5 tries per 15 minutes and scrypt is slow.
export function generatePassword(pick = randomInt) {
  const words = Array.from({ length: 4 }, () => WORDS[pick(WORDS.length)]);
  return `${words.join('-')}-${String(pick(1000)).padStart(3, '0')}`;
}
export const passwordBits = () => 4 * Math.log2(WORDS.length) + Math.log2(1000);

export function checkSlug(slug) {
  if (typeof slug !== 'string' || !SLUG_RE.test(slug)) {
    throw new Error('Bad slug: use 1-40 lowercase letters, digits and "-", not starting or ending with "-".');
  }
  if (RESERVED_SLUGS.has(slug)) throw new Error(`The slug "${slug}" is reserved.`);
  return slug;
}

const clientJson = (store, slug) => path.join(store.clientDir(slug), 'client.json');

async function mustGet(store, slug) {
  checkSlug(slug);
  const client = await store.getClient(slug);
  if (!client) throw new Error(`No client "${slug}".`);
  return client;
}

// Writes client.json without the derived "slug" field.
async function save(store, client) {
  const { slug, ...data } = client;
  const file = clientJson(store, slug);
  await writeFile(file + '.tmp', JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
  await rename(file + '.tmp', file);
}

// Regular files directly in `folder`: no dotfiles, no symlinks, no subfolders.
export async function listSource(folder) {
  let names;
  try { names = await readdir(folder); } catch { throw new Error(`Cannot read the folder ${folder}.`); }
  const files = [], skipped = [];
  for (const name of names.sort()) {
    const st = await lstat(path.join(folder, name));
    if (st.isFile() && FILE_RE.test(name)) files.push(name);
    else skipped.push(name);
  }
  return { files, skipped };
}

export async function addClient(store, { slug, title, folder, note = '', days, now = Date.now(), password = generatePassword() }) {
  checkSlug(slug);
  if (!title || !String(title).trim()) throw new Error('A title is needed.');
  if (days !== undefined && !(Number.isInteger(days) && days > 0)) throw new Error('--days must be a whole number above 0.');
  const { files, skipped } = await listSource(folder);
  if (!files.length) throw new Error(`No files to copy in ${folder}.`);
  if (await store.getClient(slug)) throw new Error(`The client "${slug}" already exists.`);

  // Build next to the final place and rename, so a failed copy leaves nothing.
  await mkdir(path.join(store.dir, 'clients'), { recursive: true });
  const tmp = await mkdtemp(path.join(store.dir, 'clients', '.new-'));
  try {
    await mkdir(path.join(tmp, 'files'));
    for (const f of files) await copyFile(path.join(folder, f), path.join(tmp, 'files', f));
    await writeFile(path.join(tmp, 'client.json'), JSON.stringify({
      title: String(title).trim(),
      note,
      passwordHash: hashPassword(password),
      createdAt: new Date(now).toISOString(),
      expiresAt: days ? new Date(now + days * 86400000).toISOString() : null,
      files,
    }, null, 2) + '\n', { mode: 0o600 });
    await rename(tmp, store.clientDir(slug));
  } catch (e) {
    await rm(tmp, { recursive: true, force: true });
    throw e;
  }
  return { slug, password, files, skipped };
}

// The last event in access.log of the given kinds, as an ISO string, or null.
async function lastVisit(store, slug) {
  const entries = await readLog(store, slug);
  const visits = entries.filter((e) => e.event === 'login_ok' || e.event === 'file_view' || e.event === 'file_download');
  return visits.length ? visits[visits.length - 1].t : null;
}

export async function readLog(store, slug) {
  checkSlug(slug);
  let text;
  try { text = await readFile(path.join(store.clientDir(slug), 'access.log'), 'utf8'); } catch { return []; }
  const out = [];
  for (const line of text.split('\n')) {
    if (!line) continue;
    try { out.push(JSON.parse(line)); } catch { /* a torn line is skipped */ }
  }
  return out;
}

// filesFromJson: count client.files instead of reading files/ (the server list
// is pulled without files/).
export async function listClients(store, now = Date.now(), { filesFromJson = false } = {}) {
  let names;
  try { names = await readdir(path.join(store.dir, 'clients')); } catch { return []; }
  const rows = [];
  for (const slug of names.sort()) {
    if (!SLUG_RE.test(slug)) continue;
    const c = await store.getClient(slug);
    if (!c) continue;
    rows.push({
      slug,
      title: c.title,
      files: filesFromJson ? (Array.isArray(c.files) ? c.files.length : 0) : (await store.listFiles(c)).length,
      createdAt: c.createdAt || null,
      expiresAt: c.expiresAt || null,
      lastVisit: await lastVisit(store, slug),
      status: c.revokedAt ? 'revoked' : Store.isExpired(c, now) ? 'expired' : 'active',
    });
  }
  return rows;
}

// A new password means a new hash; sessions carry a tag of the hash, so every
// old session stops working at once (see passwordTag in auth.mjs).
export async function changePassword(store, slug, password = generatePassword()) {
  const client = await mustGet(store, slug);
  client.passwordHash = hashPassword(password);
  await save(store, client);
  return { slug, password };
}

// Changes what the client page shows: the page title, the details line under the presentation
// (note) and the presentation's title (deckTitle). An empty string clears a field.
export async function updateClient(store, slug, fields) {
  const client = await mustGet(store, slug);
  for (const key of ['title', 'note', 'deckTitle', 'greeting']) {
    if (fields[key] === undefined) continue;
    const v = String(fields[key]).trim();
    if (key === 'title' && !v) throw new Error('The title cannot be empty.');
    if (v) client[key] = v; else delete client[key];
  }
  await save(store, client);
  return { slug, title: client.title, note: client.note || '', deckTitle: client.deckTitle || '', greeting: client.greeting || '' };
}

// Blocks the page, login and files (the service treats it like an expired
// link) and keeps the files. Sessions die with it.
export async function revokeClient(store, slug, now = Date.now()) {
  const client = await mustGet(store, slug);
  client.revokedAt = new Date(now).toISOString();
  await save(store, client);
  return { slug };
}

export async function removeClient(store, slug) {
  await mustGet(store, slug);
  await rm(store.clientDir(slug), { recursive: true, force: true });
  return { slug };
}

export function formatLog(entries) {
  return entries.map((e) => {
    const { t, event, ip, file, ...rest } = e;
    const extra = Object.keys(rest).length ? ' ' + JSON.stringify(rest) : '';
    return `${t}  ${String(event).padEnd(14)} ${ip || '-'}${file ? '  ' + file : ''}${extra}`;
  }).join('\n');
}

export function formatList(rows) {
  if (!rows.length) return 'No clients yet.';
  const day = (s) => (s ? s.slice(0, 16).replace('T', ' ') : '-');
  const table = [['SLUG', 'TITLE', 'FILES', 'CREATED', 'EXPIRES', 'LAST VISIT', 'STATUS'],
    ...rows.map((r) => [r.slug, r.title, String(r.files), day(r.createdAt), day(r.expiresAt), day(r.lastVisit), r.status])];
  const w = table[0].map((_, i) => Math.max(...table.map((r) => r[i].length)));
  return table.map((r) => r.map((c, i) => c.padEnd(w[i])).join('  ').trimEnd()).join('\n');
}
