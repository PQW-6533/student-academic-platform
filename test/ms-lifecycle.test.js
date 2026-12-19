// Microsoft sign-in, token refresh, disconnect, logout and deletion overlapping each other.
// The real Graph client against a fake Microsoft whose answers are held back until the test says so.
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

delete process.env.MS_MOCK;
process.env.MS_CLIENT_ID = 'synthetic-client';
process.env.MS_CLIENT_SECRET = 'synthetic-secret';
process.env.MS_CALENDAR = '1';
const cwd = process.cwd();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sap-ms-life-'));
process.chdir(dir);
after(() => { process.chdir(cwd); fs.rmSync(dir, { recursive: true, force: true }); });
fs.mkdirSync('docs');
const { handle } = await import('../server.js');
const auth = await import('../lib/auth.js');
const store = await import('../lib/store.js');

let ms, user = 0, name, token;
const tick = async (n = 20) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
const until = async (ok) => { for (let i = 0; i < 500 && !ok(); i++) await tick(1); assert.ok(ok(), 'the expected request was made'); };
function gate() { let open; const wait = new Promise((r) => { open = r; }); return { wait, open }; }
beforeEach(() => {
  name = 'student' + (++user);
  store.putUser(name, { uid: 9, pw: auth.hashPassword('temporary') });
  token = auth.newSession(name, { key: 'k', secret: 's' });
  ms = { n: 0, tokenCalls: [], graphCalls: [], onToken: null, onGraph: null };
});
global.fetch = async (url, opt = {}) => {
  const u = new URL(url);
  if (u.hostname === 'login.microsoftonline.com') {
    const p = Object.fromEntries(opt.body);
    ms.tokenCalls.push(p);
    const n = ++ms.n;
    const special = await ms.onToken?.(p, n);
    return special || Response.json({ access_token: 'access-' + n, refresh_token: 'refresh-' + n, expires_in: 3600 });
  }
  if (u.hostname === 'graph.microsoft.com') {
    const access = opt.headers.Authorization.slice('Bearer '.length);
    ms.graphCalls.push(access);
    const special = await ms.onGraph?.(access, u, opt);
    return special || Response.json(u.pathname.endsWith('/me') ? { id: 'id', displayName: 'for ' + access } : { value: [{ id: 'f1', name: 'Essay.docx' }] });
  }
  throw Error('unexpected ' + url);
};
async function call(method, url, body, owner = token) {
  const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), { method, url, socket: { remoteAddress: 'local' }, headers: { authorization: 'Bearer ' + owner, host: 'localhost' } });
  let status, data, location;
  await handle(req, { setHeader() {}, writeHead(n, h = {}) { status = n; location = h.Location; }, end(raw) { try { data = raw ? JSON.parse(raw) : null; } catch { data = String(raw); } } });
  return { status, data, location };
}
const start = async (owner = token) => new URL((await call('POST', '/api/me/ms/start', {}, owner)).data.url).searchParams.get('state');
const callback = async (state) => new URLSearchParams((await call('GET', `/api/ms/callback?state=${state}&code=c`, null, 'none')).location.split('#')[1]);
const finish = (handoff, owner = token) => call('POST', '/api/me/ms/finish', { handoff }, owner);
const files = (owner = token) => call('GET', '/api/me/ms/files', null, owner);
const stored = (owner = token) => auth.sessionSecret({ headers: { authorization: 'Bearer ' + owner } }, 'ms');
async function connect({ owner = token } = {}) {
  const r = await finish((await callback(await start(owner))).get('ms_handoff'), owner);
  assert.equal(r.status, 200);
}
/** Make the stored access token due for a refresh. */
const expire = (owner = token) => auth.setSessionSecret({ headers: { authorization: 'Bearer ' + owner } }, 'ms', { ...stored(owner), exp: 0 });
const holdToken = (type) => { const g = gate(); ms.onToken = async (p) => { if (p.grant_type === type) await g.wait; }; return g; };
const asked = (type) => ms.tokenCalls.filter((p) => p.grant_type === type).length;

test('disconnect during a refresh: the late answer does not reconnect', async () => {
  await connect(); expire();
  const held = holdToken('refresh_token');
  const pending = files();
  await until(() => asked('refresh_token') === 1);
  assert.equal((await call('POST', '/api/me/ms/disconnect')).data.connected, false);
  held.open();
  const r = await pending;
  assert.deepEqual([r.status, r.data.code], [409, 'ms_signed_out']);
  assert.equal(stored(), null);
  assert.equal((await call('GET', '/api/me/ms')).data.connected, false);
});

test('reconnect during a refresh: the late answer does not replace the new sign-in', async () => {
  await connect(); expire();
  const held = holdToken('refresh_token');
  const pending = files();
  await until(() => asked('refresh_token') === 1);
  await call('POST', '/api/me/ms/disconnect');
  await connect();
  const fresh = stored();
  held.open();
  assert.equal((await pending).status, 409);
  assert.deepEqual(stored(), fresh);
  assert.equal((await files()).status, 200);
  assert.equal(ms.graphCalls.at(-1), fresh.access);
});

test('an old refusal (401 or an expired refresh) does not clear the new sign-in', async () => {
  for (const how of ['graph', 'refresh']) {
    ms.onGraph = ms.onToken = null;
    await connect();
    const g = gate();
    const old = stored();
    if (how === 'graph') ms.onGraph = async (access) => { if (access === old.access) { await g.wait; return new Response(null, { status: 401 }); } };
    else { expire(); ms.onToken = async (p) => { if (p.refresh_token === old.refresh) { await g.wait; return Response.json({ error: 'invalid_grant' }, { status: 400 }); } }; }
    const before = [ms.graphCalls.length, ms.tokenCalls.length];
    const pending = files();
    await until(() => (how === 'graph' ? ms.graphCalls.length > before[0] : ms.tokenCalls.length > before[1]));
    await connect();
    const fresh = stored();
    g.open();
    assert.equal((await pending).status, 409, how);
    assert.deepEqual(stored(), fresh, how);
  }
});

test('a refusal of tokens refreshed meanwhile does not clear the refreshed ones', async () => {
  await connect();
  const old = stored(), g = gate();
  ms.onGraph = async (access) => { if (access === old.access) { await g.wait; return new Response(null, { status: 401 }); } };
  const slow = files();
  await until(() => ms.graphCalls.filter((a) => a === old.access).length === 2); // connect's own /me, then this one
  expire();
  assert.equal((await files()).status, 200);
  const refreshed = stored();
  g.open();
  await slow;
  assert.deepEqual(stored(), refreshed);
});

test('refused tokens that are still the current ones are cleared', async () => {
  await connect();
  ms.onGraph = async () => new Response(null, { status: 401 });
  assert.equal((await files()).status, 409);
  assert.equal(stored(), null);
  ms.onGraph = null;
  await connect(); expire();
  ms.onToken = async () => Response.json({ error: 'invalid_grant' }, { status: 400 });
  assert.equal((await files()).status, 409);
  assert.equal(stored(), null);
  ms.onToken = null;
  await connect(); expire();
  ms.onToken = async () => Response.json({ error: 'temporarily_unavailable' }, { status: 503 });
  assert.equal((await files()).status, 502);
  assert.ok(stored(), 'an outage keeps the sign-in');
});

test('requests at the same time share one refresh and all succeed', async () => {
  await connect(); expire();
  const held = holdToken('refresh_token');
  const all = [files(), files(), call('GET', '/api/me/ms'), files()];
  await until(() => asked('refresh_token') >= 1);
  await tick();
  held.open();
  assert.deepEqual((await Promise.all(all)).map((r) => r.status), [200, 200, 200, 200]);
  assert.equal(asked('refresh_token'), 1);
  expire();
  assert.equal((await files()).status, 200);
  assert.equal(ms.tokenCalls.at(-1).refresh_token, 'refresh-2', 'the next refresh uses the newest token');
});

test('each device refreshes its own sign-in', async () => {
  const other = auth.newSession(name, { key: 'k', secret: 's' });
  await connect(); await connect({ owner: other });
  expire(); expire(other);
  const held = holdToken('refresh_token');
  const a = files(), b = files(other);
  await until(() => asked('refresh_token') === 2);
  await call('POST', '/api/me/ms/disconnect');
  held.open();
  assert.deepEqual([(await a).status, (await b).status], [409, 200]);
  assert.equal(stored(), null);
  assert.ok(stored(other));
});

test('disconnect cancels a sign-in at every step', async () => {
  const before = await start();
  await call('POST', '/api/me/ms/disconnect');
  assert.ok((await callback(before)).get('ms_error'), 'before the callback');

  const state = await start();
  const held = holdToken('authorization_code');
  const exchanging = callback(state);
  await until(() => asked('authorization_code') === 1);
  await call('POST', '/api/me/ms/disconnect');
  held.open();
  assert.equal((await exchanging).get('ms_handoff'), null, 'while Microsoft answers the callback');

  const handoff = (await callback(await start())).get('ms_handoff');
  await call('POST', '/api/me/ms/disconnect');
  assert.equal((await finish(handoff)).status, 400, 'before the hand-off is collected');
  assert.equal(stored(), null);
});

test('only the newest sign-in of a device counts, whichever answer comes last', async () => {
  const first = await start();
  const held = gate();
  let n = 0;
  ms.onToken = async () => { if (n++ === 0) await held.wait; };
  const slow = callback(first);
  await until(() => asked('authorization_code') === 1);
  const second = (await callback(await start())).get('ms_handoff');
  held.open();
  assert.equal((await slow).get('ms_handoff'), null);
  assert.equal((await finish(second)).status, 200);
  const oldHandoff = (await callback(await start())).get('ms_handoff');
  await start();
  const kept = stored();
  assert.equal((await finish(oldHandoff)).status, 400);
  assert.deepEqual(stored(), kept, 'the existing connection is untouched');
});

test('disconnect while the new sign-in is being checked reports it as gone', async () => {
  const handoff = (await callback(await start())).get('ms_handoff');
  const g = gate();
  ms.onGraph = () => g.wait;
  const pending = finish(handoff);
  await until(() => ms.graphCalls.length === 1);
  await call('POST', '/api/me/ms/disconnect');
  g.open();
  assert.equal((await pending).status, 409);
});

test('logout or account deletion during a refresh: signed out, nothing stored or recreated', async () => {
  for (const end of [() => call('POST', '/api/logout'), () => call('DELETE', '/api/me', { password: 'temporary' })]) {
    const owner = token;
    await connect(); expire();
    const held = holdToken('refresh_token');
    const before = asked('refresh_token');
    const pending = files();
    await until(() => asked('refresh_token') === before + 1);
    assert.equal((await end()).status, 200);
    held.open();
    assert.equal((await pending).status, 401);
    assert.equal(stored(owner), null);
    assert.equal((await files(owner)).status, 401);
    token = auth.newSession(name, { key: 'k', secret: 's' });
    const again = await call('GET', '/api/me/ms');
    if (store.getUser(name)) assert.equal(again.data.connected, false); else assert.equal(again.status, 401, 'the account is gone');
    ms.onToken = null;
  }
  assert.equal(store.getUser(name), null);
});

test('logout during a callback gives no hand-off', async () => {
  const state = await start();
  const held = holdToken('authorization_code');
  const pending = callback(state);
  await until(() => asked('authorization_code') === 1);
  await call('POST', '/api/logout');
  held.open();
  assert.equal((await pending).get('ms_handoff'), null);
});

// Creating, picking and pasting a document while the connection changes.
const A = { sectionId: 111, assignmentId: 222 };
const linked = async (owner = token) => (await call('GET', '/api/me/links', null, owner)).data.links['111:222'] || [];
const doc = () => Response.json({ id: 'doc1', name: 'Lab.docx', webUrl: 'https://school.sharepoint.com/doc1' });
const SHARE = 'https://school.sharepoint.com/doc1';
const operations = {
  create: () => call('POST', '/api/me/ms/create', { ...A, title: 'Lab', course: 'Bio' }),
  pick: () => call('POST', '/api/me/links', { ...A, itemId: 'doc1' }),
  paste: () => call('POST', '/api/me/links', { ...A, url: SHARE }),
};
const changes = {
  disconnecting: async () => { await call('POST', '/api/me/ms/disconnect'); },
  reconnecting: async () => { await call('POST', '/api/me/ms/disconnect'); await connect(); },
  'replacing the connection': () => connect(),
};
for (const [what, operate] of Object.entries(operations)) {
  for (const [how, change] of Object.entries(changes)) {
    for (const waiting of ['Graph', 'a refresh']) {
      test(`${what}: ${how} while waiting for ${waiting} saves no link`, async () => {
        await connect();
        const old = stored(), g = gate();
        let held = false;
        if (waiting === 'Graph') ms.onGraph = async (access) => { if (access === old.access) { held = true; await g.wait; return doc(); } };
        else { expire(); ms.onToken = async (p) => { if (p.refresh_token === old.refresh) { held = true; await g.wait; } }; }
        const pending = operate();
        await until(() => held);
        await change();
        const fresh = stored();
        g.open();
        const r = await pending;
        assert.deepEqual([r.status, r.data.code], [409, 'ms_signed_out']);
        assert.deepEqual(await linked(), []);
        assert.deepEqual(stored(), fresh, 'the newer connection is untouched');
      });
    }
  }
  test(`${what}: still links when the connection stays, also across its own token refresh`, async () => {
    await connect(); expire();
    ms.onGraph = async () => doc();
    assert.equal((await operate()).status, 200);
    assert.deepEqual((await linked()).map((l) => [l.kind, l.itemId]), [['onedrive', 'doc1']]);
  });
  test(`${what}: signing out meanwhile saves no link`, async () => {
    await connect();
    const g = gate(), before = ms.graphCalls.length;
    ms.onGraph = async () => { await g.wait; return doc(); };
    const pending = operate();
    await until(() => ms.graphCalls.length > before);
    await call('POST', '/api/logout');
    g.open();
    assert.equal((await pending).status, 401);
    assert.deepEqual(await linked(auth.newSession(name, { key: 'k', secret: 's' })), []);
  });
}
test('a pasted link that needs no Microsoft lookup works with or without a connection', async () => {
  assert.equal((await operations.paste()).data.link.kind, 'url');
  await connect();
  const before = ms.graphCalls.length;
  assert.equal((await call('POST', '/api/me/links', { ...A, url: 'https://notability.com/n/1' })).status, 200);
  assert.equal(ms.graphCalls.length, before);
});

// --- Outlook calendar ---
const outlook = () => call('GET', '/api/me/ms/calendar?from=2026-12-01&to=2026-12-31');
const row = (n) => ({ id: 'e' + n, subject: 'Event ' + n, start: { dateTime: '2026-12-15T20:00:00.0000000', timeZone: 'UTC' }, end: { dateTime: '2026-12-15T21:00:00.0000000', timeZone: 'UTC' } });
test('Outlook: asks for UTC and basic fields, follows every page', async () => {
  await connect();
  assert.match(ms.tokenCalls.at(-1).scope, /Calendars\.ReadBasic/);
  const asked = [];
  ms.onGraph = async (_, u, opt) => {
    asked.push([u, opt.headers.Prefer]);
    return Response.json(asked.length === 1 ? { value: [row(1)], '@odata.nextLink': 'https://graph.microsoft.com/v1.0/me/calendarView?$skip=1' } : { value: [row(2)] });
  };
  const r = await outlook();
  assert.deepEqual([r.status, r.data.partial, r.data.events.map((e) => e.title)], [200, false, ['Event 1', 'Event 2']]);
  const [u] = asked[0];
  assert.equal(u.pathname, '/v1.0/me/calendarView');
  assert.deepEqual([u.searchParams.get('startDateTime'), u.searchParams.get('endDateTime')], ['2026-11-30T00:00:00Z', '2027-01-02T00:00:00Z']);
  assert.doesNotMatch(u.searchParams.get('$select'), /body|attendees/);
  assert.ok(asked.every(([, prefer]) => prefer === 'outlook.timezone="UTC"'));
});
test('Outlook: a next page somewhere else is never followed, endless pages are cut off and reported', async () => {
  await connect();
  ms.onGraph = async () => Response.json({ value: [row(1)], '@odata.nextLink': 'https://evil.example/v1.0/me' });
  assert.equal((await outlook()).status, 502);
  let n = 0;
  ms.onGraph = async () => Response.json({ value: [row(++n)], '@odata.nextLink': 'https://graph.microsoft.com/v1.0/me/calendarView?$skip=' + n });
  const r = await outlook();
  assert.deepEqual([r.data.partial, r.data.events.length], [true, 10]);
});
test('Outlook: not allowed by the school keeps the connection, disconnecting meanwhile returns nothing', async () => {
  await connect();
  ms.onGraph = async () => new Response(null, { status: 403 });
  assert.equal((await outlook()).status, 403);
  assert.ok(stored());
  const held = gate(), before = ms.graphCalls.length;
  ms.onGraph = async () => { await held.wait; return Response.json({ value: [row(1)] }); };
  const pending = outlook();
  await until(() => ms.graphCalls.length > before);
  await call('POST', '/api/me/ms/disconnect');
  held.open();
  const r = await pending;
  assert.deepEqual([r.status, r.data.events], [409, undefined]);
});
