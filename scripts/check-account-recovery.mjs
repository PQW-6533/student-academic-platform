// Recovery drill for data/app.sqlite (accounts, encrypted keys, sessions, document links).
// Synthetic data only. Run in an empty working directory: SAP_ROOT=<checkout> node check-account-recovery.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { DatabaseSync, backup } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = pathToFileURL(path.resolve(process.env.SAP_ROOT) + '/').href;
const load = (name) => import(root + name);
const [auth, vault, store, links] = await Promise.all(['auth', 'vault', 'store', 'links'].map((n) => load(`lib/${n}.js`)));
const creds = { key: 'syntheticKey', secret: 'syntheticSecret' };
for (const name of ['first', 'second']) {
  vault.saveAccountKeys(name, 'password-' + name, creds, () => store.putUser(name, { uid: 7, pw: auth.hashPassword('password-' + name) }));
}
links.addLink('first', '1:2', { kind: 'url', name: 'Essay', webUrl: 'https://example.invalid/', via: 'pasted' });
const token = auth.newSession('first', creds);
assert.ok(fs.statSync('data/app.sqlite-wal').size > 0, 'changes are still in the write-ahead log, so a plain copy would miss them');

// Online backup while the app has the database open.
const restored = path.resolve('data', 'recovery-drill');
fs.mkdirSync(path.join(restored, 'data'), { recursive: true, mode: 0o700 });
const copy = path.join(restored, 'data', 'app.sqlite');
const live = new DatabaseSync('data/app.sqlite', { readOnly: true });
await backup(live, copy);
live.close();
fs.chmodSync(copy, 0o600);
store.deleteUser('second'); // after the backup: must not affect the copy

// Open the copy the way a restarted server would: new process, new data directory.
const check = `
  import assert from 'node:assert/strict';
  import { Readable } from 'node:stream';
  const root = process.env.DRILL_ROOT, token = process.env.DRILL_TOKEN;
  global.fetch = async () => { throw Error('network disabled'); };
  const { handle } = await import(root + 'server.js');
  const { appDb } = await import(root + 'lib/db.js');
  async function call(method, url, body, bearer = '') {
    const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), { method, url,
      socket: { remoteAddress: 'local' }, headers: { authorization: 'Bearer ' + bearer, 'content-type': 'application/json' } });
    let status, data;
    await handle(req, { req, setHeader() {}, writeHead(n) { status = n; }, end(raw) { data = JSON.parse(raw); } });
    return { status, data };
  }
  assert.equal(appDb().prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  assert.equal(appDb().prepare('PRAGMA user_version').get().user_version, 1);
  assert.equal((await call('GET', '/api/me/account', null, token)).data.username, 'first', 'the session survives');
  assert.equal((await call('GET', '/api/me/links', null, token)).data.links['1:2'][0].name, 'Essay');
  for (const name of ['first', 'second']) {
    assert.equal((await call('POST', '/api/login', { username: name, password: 'wrong-password' })).status, 401);
    const r = await call('POST', '/api/login', { username: name, password: 'password-' + name });
    assert.equal(r.status, 200, name + ' signs in, so the password and the encrypted key both came back');
    assert.deepEqual((await call('GET', '/api/me/links', null, r.data.token)).data.links, name === 'first' ? (await call('GET', '/api/me/links', null, token)).data.links : {});
  }
  assert.equal((await call('DELETE', '/api/me', { password: 'password-first' }, token)).status, 200);
  assert.equal((await call('POST', '/api/login', { username: 'first', password: 'password-first' })).status, 401);
  assert.equal((await call('POST', '/api/login', { username: 'second', password: 'password-second' })).status, 200, 'writes still work');
`;
execFileSync(process.execPath, ['--input-type=module', '-e', check], { cwd: restored, stdio: 'inherit',
  env: { ...process.env, DRILL_ROOT: root, DRILL_TOKEN: token } });
assert.ok(store.getUser('first') && auth.sessionActive(auth.sessionId({ headers: { authorization: 'Bearer ' + token } }), 'first'), 'the original is untouched');
console.log('PASS', process.version, 'account, encrypted key, session and link backup and restore');
