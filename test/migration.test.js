// Importing the old JSON / .enc files, stopped halfway. The server runs in child processes: one is
// killed right after the import is committed, the next one has to cope with what it left behind.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = new URL('../', import.meta.url).href;
const prelude = `
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
global.fetch = async () => { throw Error('network disabled'); };
const { handle } = await import('${root}server.js');
const auth = await import('${root}lib/auth.js');
const vault = await import('${root}lib/vault.js');
const store = await import('${root}lib/store.js');
const links = await import('${root}lib/links.js');
const { appDb } = await import('${root}lib/db.js');
async function call(method, url, body, token = '') {
  const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), { method, url,
    socket: { remoteAddress: 'local' }, headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' } });
  let status, data;
  await handle(req, { req, setHeader() {}, writeHead(n) { status = n; }, end(raw) { data = JSON.parse(raw); } });
  return { status, data };
}
const login = (u) => call('POST', '/api/login', { username: u, password: 'password-' + u });
const crashOnRename = (name) => { const real = fs.renameSync; fs.renameSync = (a, b) => { if (path.basename(String(a)) === name) process.kill(process.pid, 'SIGKILL'); return real(a, b); }; };
`;
function run(dir, code, killed = false) {
  const r = spawnSync(process.execPath, ['--no-warnings', '--input-type=module', '-e', prelude + code], { cwd: dir, encoding: 'utf8' });
  if (killed) return assert.equal(r.signal, 'SIGKILL', r.stderr);
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split('\n').at(-1) || 'null');
}
const linkFile = (u) => 'links/' + crypto.createHash('sha256').update('sap-links:' + u).digest('hex').slice(0, 32) + '.json';

/** A data folder as the version before SQLite left it, with two students. */
function oldData(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sap-migration-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const made = run(dir, `
    const out = { keys: {}, users: {}, sessions: {} };
    for (const u of ['leaver', 'stayer']) {
      const creds = { key: 'key-' + u, secret: 'secret-' + u };
      vault.saveAccountKeys(u, 'password-' + u, creds, () => store.putUser(u, { uid: 9, pw: auth.hashPassword('password-' + u) }));
      out[u] = auth.newSession(u, creds);
      out.keys[u] = appDb().prepare('SELECT box FROM keyfiles WHERE username = ?').get(u).box;
    }
    for (const r of appDb().prepare('SELECT * FROM records').all()) out[r.collection.split('.')[0]][r.id] = JSON.parse(r.value);
    console.log(JSON.stringify(out));`);
  const data = path.join(dir, 'data');
  fs.rmSync(data, { recursive: true });
  for (const d of ['keys', 'links']) fs.mkdirSync(path.join(data, d), { recursive: true });
  const write = (f, v) => fs.writeFileSync(path.join(data, f), typeof v === 'string' ? v : JSON.stringify(v));
  write('users.json', made.users);
  write('sessions.json', made.sessions);
  for (const u of ['leaver', 'stayer']) {
    write(`keys/${u}.enc`, made.keys[u]);
    write(linkFile(u), { '1:2': [{ id: 'a1', kind: 'url', name: 'Doc of ' + u, webUrl: 'https://example.invalid/', via: 'pasted', at: '2026-01-01T00:00:00Z' }] });
  }
  return { dir, data, token: made };
}
function* walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) yield* walk(f); else yield f; } }
/** Files whose name or contents still mention this student. */
function traces(data, u) {
  const own = [u, 'Doc of ' + u];
  return [...walk(data)].filter((f) => f.includes(`/${u}.`) || f.includes(linkFile(u)) || own.some((s) => fs.readFileSync(f).includes(s))).map((f) => path.relative(data, f));
}
const everything = (u, token) => `
  const t = ${JSON.stringify(token)};
  const s = await login('${u}');
  console.log(JSON.stringify([s.status, (await call('GET', '/api/me/account', null, t)).status,
    (await call('GET', '/api/me/links', null, t)).data.links?.['1:2']?.[0].name ?? null]));`;

const files = { users: 'users.json', sessions: 'sessions.json', keys: 'leaver.enc', links: path.basename(linkFile('leaver')) };
const touch = `await login('leaver'); await call('GET', '/api/me/links', null, TOKEN);`;

for (const [kind, name] of Object.entries(files)) {
  test(`stopped after importing ${kind}: the next start finishes it, nothing is lost or doubled`, (t) => {
    const { dir, data, token } = oldData(t);
    const use = touch.replace('TOKEN', JSON.stringify(token.leaver));
    run(dir, `crashOnRename('${name}'); ${use}`, true);
    const original = [...walk(data)].find((f) => path.basename(f) === name);
    assert.ok(original && !fs.existsSync(original + '.migrated'), 'the original was left behind');
    for (let i = 0; i < 2; i++) {
      for (const u of ['leaver', 'stayer']) assert.deepEqual(run(dir, everything(u, token[u])), [200, 200, 'Doc of ' + u]);
      assert.ok(!fs.existsSync(original) && fs.existsSync(original + '.migrated'), 'now a backup');
    }
  });

  test(`stopped after importing ${kind}: deleting the account leaves no trace and no way back`, (t) => {
    const { dir, data, token } = oldData(t);
    const use = touch.replace('TOKEN', JSON.stringify(token.leaver));
    run(dir, `crashOnRename('${name}'); ${use}`, true);
    assert.equal(run(dir, `${use} console.log((await call('DELETE', '/api/me', { password: 'password-leaver' }, ${JSON.stringify(token.leaver)})).status);`), 200);
    assert.deepEqual(traces(data, 'leaver'), []);
    for (let i = 0; i < 2; i++) {
      assert.deepEqual(run(dir, everything('leaver', token.leaver)), [401, 401, null]);
      assert.deepEqual(run(dir, everything('stayer', token.stayer)), [200, 200, 'Doc of stayer']);
    }
    assert.deepEqual(traces(data, 'leaver'), []);
  });
}

test('a rename that fails while running: deletion in the same process still cleans the originals', (t) => {
  const { dir, data, token } = oldData(t);
  const status = run(dir, `const real = fs.renameSync; fs.renameSync = (a, b) => { if (String(b).endsWith('.migrated') && !String(a).endsWith('.tmp')) throw Object.assign(Error('busy'), { code: 'EBUSY' }); return real(a, b); };
    ${touch.replace('TOKEN', JSON.stringify(token.leaver))}
    console.log((await call('DELETE', '/api/me', { password: 'password-leaver' }, ${JSON.stringify(token.leaver)})).status);`);
  assert.equal(status, 200);
  assert.ok(fs.existsSync(path.join(data, 'users.json')), 'the shared original is still there, without the student');
  assert.deepEqual(traces(data, 'leaver'), []);
  assert.deepEqual(run(dir, everything('stayer', token.stayer)), [200, 200, 'Doc of stayer']);
});

test('an account deleted earlier is dropped from an original the older version had left behind', (t) => {
  const { dir, data, token } = oldData(t);
  const users = fs.readFileSync(path.join(data, 'users.json')), sessions = fs.readFileSync(path.join(data, 'sessions.json'));
  run(dir, `${touch.replace('TOKEN', JSON.stringify(token.leaver))} await call('DELETE', '/api/me', { password: 'password-leaver' }, ${JSON.stringify(token.leaver)}); console.log(1);`);
  for (const [f, bytes] of [['users.json', users], ['sessions.json', sessions]]) { // as if it had never been renamed
    fs.rmSync(path.join(data, f + '.migrated'));
    fs.writeFileSync(path.join(data, f), bytes);
  }
  assert.deepEqual(run(dir, everything('leaver', token.leaver)), [401, 401, null]);
  assert.deepEqual(traces(data, 'leaver'), []);
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(data, 'users.json.migrated')))), ['stayer']);
});

test('an old file that appears next to its backup is neither imported nor overwritten', (t) => {
  const { dir, data, token } = oldData(t);
  run(dir, `${touch.replace('TOKEN', JSON.stringify(token.leaver))} console.log(1);`);
  const backup = fs.readFileSync(path.join(data, 'users.json.migrated'), 'utf8');
  const stray = JSON.stringify({ leaver: { uid: 1 }, ghost: { uid: 2 } });
  fs.writeFileSync(path.join(data, 'users.json'), stray);
  assert.deepEqual(run(dir, `console.log(JSON.stringify([store.getUser('ghost'), store.getUser('leaver').uid]));`), [null, 9]);
  assert.equal(fs.readFileSync(path.join(data, 'users.json'), 'utf8'), stray);
  assert.equal(fs.readFileSync(path.join(data, 'users.json.migrated'), 'utf8'), backup);
});
