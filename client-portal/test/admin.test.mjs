import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, readFile, readdir, symlink, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { verifyPassword } from '../lib/auth.mjs';
import { Store } from '../lib/store.mjs';
import { createPortal } from '../lib/app.mjs';
import * as admin from '../lib/admin.mjs';
import { remoteConfig, withRemote } from '../lib/remote.mjs';

let tmp, data, src, store;

before(async () => {
  tmp = await mkdtemp(path.join(os.tmpdir(), 'portal-admin-'));
  data = path.join(tmp, 'data');
  src = path.join(tmp, 'src');
  await mkdir(src);
  await writeFile(path.join(src, 'deck.pdf'), '%PDF deck');
  await writeFile(path.join(src, 'photo.png'), 'png');
  await writeFile(path.join(src, '.DS_Store'), 'junk');
  await mkdir(path.join(src, 'sub'));
  await symlink(path.join(tmp, 'src', 'deck.pdf'), path.join(src, 'link.pdf'));
  store = new Store(data);
});
after(() => rm(tmp, { recursive: true, force: true }));

test('slug validation', () => {
  for (const ok of ['acme', 'a', 'acme-2', '0day', 'a'.repeat(40)]) assert.equal(admin.checkSlug(ok), ok);
  for (const bad of ['', 'Acme', '-acme', 'acme-', 'ac me', 'a/b', '../x', '..', 'a.b', 'a_b', 'a'.repeat(41), 'static', 'admin', 'ü', undefined, null]) {
    assert.throws(() => admin.checkSlug(bad), undefined, String(bad));
  }
});

test('generated passwords: shape, variety, enough entropy', () => {
  assert.equal(new Set(admin.WORDS).size, admin.WORDS.length, 'no duplicate words');
  assert.ok(admin.WORDS.every((w) => /^[a-z]{3,10}$/.test(w)), 'readable words');
  assert.ok(admin.passwordBits() >= 37, `bits: ${admin.passwordBits()}`);
  const seen = new Set();
  for (let i = 0; i < 300; i++) {
    const p = admin.generatePassword();
    assert.match(p, /^[a-z]+(-[a-z]+){3}-\d{3}$/);
    assert.ok(p.split('-').slice(0, 4).every((w) => admin.WORDS.includes(w)));
    seen.add(p);
  }
  assert.ok(seen.size >= 299, 'passwords do not repeat');
});

test('add: copies plain files, hashes the password, never stores it', async () => {
  const res = await admin.addClient(store, { slug: 'acme', title: 'Acme', folder: src, note: 'hi', days: 30, now: Date.parse('2026-12-10T10:00:00Z') });
  assert.deepEqual(res.files, ['deck.pdf', 'photo.png']);
  assert.deepEqual(res.skipped.sort(), ['.DS_Store', 'link.pdf', 'sub']);
  assert.deepEqual((await readdir(path.join(data, 'clients', 'acme', 'files'))).sort(), ['deck.pdf', 'photo.png']);
  const raw = await readFile(path.join(data, 'clients', 'acme', 'client.json'), 'utf8');
  assert.ok(!raw.includes(res.password), 'plain password is not on disk');
  const json = JSON.parse(raw);
  assert.equal(json.expiresAt, '2027-01-09T10:00:00.000Z');
  assert.equal(json.note, 'hi');
  assert.ok(await verifyPassword(res.password, json.passwordHash));
  assert.ok(!(await verifyPassword('wrong', json.passwordHash)));
  assert.equal((await stat(path.join(data, 'clients', 'acme', 'client.json'))).mode & 0o077, 0, 'client.json is private');
  assert.deepEqual((await readdir(path.join(data, 'clients'))).filter((n) => n.startsWith('.')), [], 'no temp dirs left');
});

test('add: refuses duplicates, bad input and empty folders', async () => {
  await assert.rejects(admin.addClient(store, { slug: 'acme', title: 'x', folder: src }), /already exists/);
  await assert.rejects(admin.addClient(store, { slug: 'Bad Slug', title: 'x', folder: src }), /Bad slug/);
  await assert.rejects(admin.addClient(store, { slug: 'b1', title: ' ', folder: src }), /title/);
  await assert.rejects(admin.addClient(store, { slug: 'b1', title: 'x', folder: src, days: 0 }), /--days/);
  await assert.rejects(admin.addClient(store, { slug: 'b1', title: 'x', folder: src, days: 1.5 }), /--days/);
  await assert.rejects(admin.addClient(store, { slug: 'b1', title: 'x', folder: path.join(tmp, 'nope') }), /Cannot read/);
  const empty = path.join(tmp, 'empty'); await mkdir(empty);
  await assert.rejects(admin.addClient(store, { slug: 'b1', title: 'x', folder: empty }), /No files/);
  assert.equal(await store.getClient('b1'), null);
  assert.deepEqual((await readdir(path.join(data, 'clients'))).sort(), ['acme']);
});

test('list: files, dates, last visit, status', async () => {
  await admin.addClient(store, { slug: 'globex', title: 'Globex', folder: src, days: 1, now: Date.now() - 3 * 86400000 });
  await store.log('acme', { event: 'login_failed', ip: '1.1.1.1' });
  await store.log('acme', { event: 'login_ok', ip: '1.1.1.1' });
  const rows = await admin.listClients(store);
  assert.deepEqual(rows.map((r) => r.slug), ['acme', 'globex']);
  const acme = rows[0];
  assert.equal(acme.files, 2);
  assert.equal(acme.title, 'Acme');
  assert.ok(acme.lastVisit);
  assert.equal(acme.expiresAt, '2027-01-09T10:00:00.000Z');
  assert.equal((await admin.listClients(store, Date.parse('2027-02-01'))).find((r) => r.slug === 'acme').status, 'expired');
  assert.equal(acme.status, Date.now() < Date.parse('2027-01-09T10:00:00Z') ? 'active' : 'expired');
  assert.equal(rows[1].lastVisit, null);
  assert.equal(rows[1].status, 'expired');
  assert.match(admin.formatList(rows), /SLUG\s+TITLE\s+FILES[\s\S]*acme\s+Acme\s+2/);
  assert.equal(admin.formatList([]), 'No clients yet.');
});

test('password: new hash, old password and old sessions stop working', async () => {
  const portal = createPortal({ dataDir: data, secret: 'test-secret-test-secret-test-secret' });
  await new Promise((r) => portal.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${portal.server.address().port}`;
  try {
    const { password: first } = await admin.addClient(store, { slug: 'initech', title: 'Initech', folder: src });
    const login = (pw) => fetch(`${base}/c/initech/login`, {
      method: 'POST', redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: base },
      body: new URLSearchParams({ password: pw }).toString(),
    });
    const res = await login(first);
    const cookie = res.headers.get('set-cookie').split(';')[0];
    const file = () => fetch(`${base}/c/initech/f/deck.pdf`, { headers: { Cookie: cookie } });
    assert.equal((await file()).status, 200);

    const { password: second } = await admin.changePassword(store, 'initech');
    assert.notEqual(second, first);
    assert.equal((await file()).status, 401, 'old session is dead');
    const page = await fetch(`${base}/c/initech`, { headers: { Cookie: cookie } });
    assert.match(await page.text(), /<form/i, 'old session sees the login form');
    assert.equal((await login(first)).headers.get('set-cookie'), null, 'old password rejected');
    const again = await login(second);
    assert.ok(again.headers.get('set-cookie'));
    const cookie2 = again.headers.get('set-cookie').split(';')[0];

    // revoke: sessions and logins stop, files stay on disk
    await admin.revokeClient(store, 'initech');
    assert.equal((await fetch(`${base}/c/initech/f/deck.pdf`, { headers: { Cookie: cookie2 } })).status, 410);
    assert.equal((await fetch(`${base}/c/initech`, { headers: { Cookie: cookie2 } })).status, 410);
    assert.equal((await login(second)).status, 410);
    assert.equal((await store.listFiles(await store.getClient('initech'))).length, 2);
    assert.equal((await admin.listClients(store)).find((r) => r.slug === 'initech').status, 'revoked');
  } finally {
    portal.server.close();
  }
});

test('password/revoke/remove on a missing client fail clearly', async () => {
  await assert.rejects(admin.changePassword(store, 'nobody'), /No client/);
  await assert.rejects(admin.revokeClient(store, 'nobody'), /No client/);
  await assert.rejects(admin.removeClient(store, 'nobody'), /No client/);
  await assert.rejects(admin.removeClient(store, '../acme'), /Bad slug/);
});

test('remove deletes the client folder only', async () => {
  await admin.removeClient(store, 'globex');
  assert.equal(await store.getClient('globex'), null);
  assert.ok(await store.getClient('acme'));
});

test('log is readable', async () => {
  const entries = await admin.readLog(store, 'acme');
  assert.deepEqual(entries.map((e) => e.event), ['login_failed', 'login_ok']);
  assert.match(admin.formatLog(entries), /login_ok\s+1\.1\.1\.1/);
  assert.deepEqual(await admin.readLog(store, 'never-logged'), []);
});

test('--server config: needs env, no hard-coded host, rejects odd values', () => {
  assert.throws(() => remoteConfig({}), /PORTAL_SSH_HOST/);
  assert.throws(() => remoteConfig({ PORTAL_SSH_HOST: '-oProxyCommand=x', PORTAL_REMOTE_DATA: '/srv/p' }), /looks wrong/);
  assert.throws(() => remoteConfig({ PORTAL_SSH_HOST: 'h', PORTAL_REMOTE_DATA: "/srv/p'; rm -rf /" }), /absolute/);
  assert.throws(() => remoteConfig({ PORTAL_SSH_HOST: 'h', PORTAL_REMOTE_DATA: 'relative' }), /absolute/);
  assert.deepEqual(remoteConfig({ PORTAL_SSH_HOST: 'portal', PORTAL_REMOTE_DATA: '/srv/p/' }), { host: 'portal', dir: '/srv/p' });
});

test('--server flow with a fake ssh/rsync: pulls, changes, pushes without access.log', async () => {
  const calls = [];
  const exec = async (cmd, a) => { calls.push([cmd, ...a]); };
  const env = { PORTAL_SSH_HOST: 'portal', PORTAL_REMOTE_DATA: '/srv/p' };
  await withRemote({ slug: 'zed', push: true, withFiles: true, env, exec }, async (s) => {
    await admin.addClient(s, { slug: 'zed', title: 'Zed', folder: src });
  });
  const push = calls.filter(([c]) => c === 'rsync').pop();
  assert.ok(push.includes('--exclude') && push.includes('access.log'));
  assert.ok(push.at(-1).startsWith('portal:/srv/p/clients/zed/'));
  assert.ok(calls.some(([c, h, cmd]) => c === 'ssh' && h === 'portal' && /mkdir -p '\/srv\/p\/clients\/zed'/.test(cmd)));
  await assert.rejects(withRemote({ slug: '../x', env, exec }, async () => {}), /Bad slug/);
});

test('--server list counts files from client.json (files/ is not pulled)', async () => {
  const env = { PORTAL_SSH_HOST: 'portal', PORTAL_REMOTE_DATA: '/srv/p' };
  const rows = await withRemote({ env, exec: async () => {} }, async (s) => {
    const dir = s.clientDir('remo');
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'client.json'), JSON.stringify({ title: 'Remo', passwordHash: 'x', files: ['a', 'b'] }));
    return admin.listClients(s, Date.now(), { filesFromJson: true });
  });
  assert.equal(rows.find((r) => r.slug === 'remo').files, 2);
});
