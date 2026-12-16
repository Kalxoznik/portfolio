// npm run client:<command> -- ...   (see README, "Client commands")
import path from 'node:path';
import readline from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { Store } from '../lib/store.mjs';
import * as admin from '../lib/admin.mjs';
import { withRemote, removeRemote } from '../lib/remote.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.PORTAL_DATA || path.join(here, '..', 'data');
const baseUrl = (process.env.PORTAL_BASE_URL || 'https://maxshakurov.com').replace(/\/+$/, '');

const USAGE = `Usage (from client-portal/, add "--" before options when using npm):
  npm run client:add -- <slug> "<title>" <folder> [--note "..."] [--days N]
  npm run client:set -- <slug> [--title "..."] [--note "..."] [--deck-title "..."] [--greeting "Morya"]
  npm run client:list
  npm run client:password -- <slug>
  npm run client:revoke -- <slug>
  npm run client:remove -- <slug> [--yes]
  npm run client:log -- <slug>
Target: --local (default, writes into PORTAL_DATA) or --server (ssh/rsync; needs
PORTAL_SSH_HOST and PORTAL_REMOTE_DATA).`;

const { values: opt, positionals: pos } = parseArgs({
  allowPositionals: true,
  options: {
    note: { type: 'string' }, title: { type: 'string' }, 'deck-title': { type: 'string' }, greeting: { type: 'string' }, days: { type: 'string' }, yes: { type: 'boolean' },
    local: { type: 'boolean' }, server: { type: 'boolean' },
  },
});
const [cmd, ...args] = pos;

function fail(msg) { console.error(msg); process.exit(1); }

async function confirm(question, expected) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try { return (await rl.question(question)).trim() === expected; } finally { rl.close(); }
}

// Runs fn(store) on the chosen target.
async function on(fn, remoteOpts = {}) {
  if (opt.server && opt.local) fail('Choose --local or --server, not both.');
  if (!opt.server) return fn(new Store(dataDir));
  return withRemote(remoteOpts, fn);
}

function showCredentials({ slug, password }, extra = '') {
  console.log(`\nLink:      ${baseUrl}/c/${slug}`);
  console.log(`Password:  ${password}`);
  console.log(`${extra}\nThe password is shown only now and is not stored anywhere (only its hash).`);
  console.log('Send the link and the password in separate messages.\n');
}

async function main() {
  const slug = args[0];
  switch (cmd) {
    case 'add': {
      const [, title, folder] = args;
      if (!slug || !title || !folder) fail(USAGE);
      let days;
      if (opt.days !== undefined) { days = Number(opt.days); }
      const where = opt.server ? 'the server' : dataDir;
      const res = await on((store) => admin.addClient(store, {
        slug, title, folder: path.resolve(folder), note: opt.note || '', days,
      }), { slug, push: true, withFiles: true });
      console.log(`Added "${slug}" to ${where}: ${res.files.length} file(s): ${res.files.join(', ')}`);
      if (res.skipped.length) console.log(`Skipped (not plain files): ${res.skipped.join(', ')}`);
      if (days) console.log(`The link expires in ${days} day(s).`);
      showCredentials(res);
      break;
    }
    case 'set': {
      if (!slug) fail(USAGE);
      const fields = { title: opt.title, note: opt.note, deckTitle: opt['deck-title'], greeting: opt.greeting };
      if (Object.values(fields).every((v) => v === undefined)) fail('Nothing to change: pass --title, --note, --deck-title or --greeting.');
      const res = await on((store) => admin.updateClient(store, slug, fields), { slug, push: true });
      console.log(`Updated "${slug}": title "${res.title}", deck title "${res.deckTitle}", details "${res.note}", greeting "${res.greeting}"`);
      break;
    }
    case 'list': {
      const rows = await on((store) => admin.listClients(store, Date.now(), { filesFromJson: Boolean(opt.server) }));
      console.log(admin.formatList(rows));
      break;
    }
    case 'password': {
      if (!slug) fail(USAGE);
      const res = await on((store) => admin.changePassword(store, slug), { slug, push: true });
      console.log(`New password for "${slug}". Old sessions stop working.`);
      showCredentials(res);
      break;
    }
    case 'revoke': {
      if (!slug) fail(USAGE);
      await on((store) => admin.revokeClient(store, slug), { slug, push: true });
      console.log(`Revoked "${slug}": the link and all sessions are blocked, the files are kept.`);
      break;
    }
    case 'remove': {
      if (!slug) fail(USAGE);
      admin.checkSlug(slug);
      if (!opt.yes && !(await confirm(`This deletes "${slug}" and all its files for good. Type the slug to confirm: `, slug))) {
        fail('Not confirmed, nothing removed.');
      }
      if (opt.server) await removeRemote(slug);
      else await admin.removeClient(new Store(dataDir), slug);
      console.log(`Removed "${slug}".`);
      break;
    }
    case 'log': {
      if (!slug) fail(USAGE);
      const entries = await on((store) => admin.readLog(store, slug), { slug });
      console.log(entries.length ? admin.formatLog(entries) : 'The log is empty.');
      break;
    }
    default:
      fail(USAGE);
  }
}

main().catch((e) => fail(`Error: ${e.message}`));
