// --server: the same commands against the data directory on the server, over
// ssh/rsync. The host is an alias from ~/.ssh/config (PORTAL_SSH_HOST); the
// remote data path is PORTAL_REMOTE_DATA. Nothing about the server is in the repo.
// Method: pull what the command needs into a temp dir, run the normal local
// code there, push the changed client back. access.log is never pushed (the
// server owns it).
import { mkdtemp, rm, mkdir } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';
import path from 'node:path';
import { Store } from './store.mjs';
import { checkSlug } from './admin.mjs';

const run = promisify(execFile);

export function remoteConfig(env = process.env) {
  const host = env.PORTAL_SSH_HOST, dir = env.PORTAL_REMOTE_DATA;
  if (!host || !dir) {
    throw new Error('--server needs PORTAL_SSH_HOST (a host alias from ~/.ssh/config) and PORTAL_REMOTE_DATA (the data folder on the server).');
  }
  if (!/^[A-Za-z0-9._@-]+$/.test(host) || host.startsWith('-')) throw new Error('PORTAL_SSH_HOST looks wrong.');
  if (!path.posix.isAbsolute(dir) || /[\0\n']/.test(dir)) throw new Error('PORTAL_REMOTE_DATA must be an absolute path.');
  return { host, dir: dir.replace(/\/+$/, '') };
}

// Runs fn(store) on a temp copy of the server's data; `slug` is the client to
// push back afterwards (null = read only), `withFiles` also pulls/pushes files/.
export async function withRemote({ slug = null, push = false, withFiles = false, env = process.env, exec = run }, fn) {
  const { host, dir } = remoteConfig(env);
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'portal-remote-'));
  const local = new Store(tmp);
  const rsync = (...args) => exec('rsync', ['-a', '-e', 'ssh', ...args]);
  try {
    await mkdir(path.join(tmp, 'clients'), { recursive: true });
    const filter = withFiles ? [] : ['--exclude', 'files/'];
    if (slug) {
      checkSlug(slug);
      // A missing remote client is fine for `add`; rsync exits 23 then.
      await rsync(...filter, `${host}:${dir}/clients/${slug}/`, `${tmp}/clients/${slug}/`).catch((e) => {
        if (!push) throw e;
        if (e.code !== 23 && e.code !== 12) throw e;
      });
    } else {
      await rsync(...filter, '--include', '*/', '--include', 'client.json', '--include', 'access.log', '--exclude', '*',
        `${host}:${dir}/clients/`, `${tmp}/clients/`);
    }
    const result = await fn(local);
    if (push && slug) {
      const excl = ['--exclude', 'access.log'];
      await exec('ssh', [host, `mkdir -p '${dir}/clients/${slug}'`]);
      await rsync(...excl, `${tmp}/clients/${slug}/`, `${host}:${dir}/clients/${slug}/`);
    }
    return result;
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

export async function removeRemote(slug, { env = process.env, exec = run } = {}) {
  checkSlug(slug);
  const { host, dir } = remoteConfig(env);
  await exec('ssh', [host, `rm -rf -- '${dir}/clients/${slug}'`]);
}
