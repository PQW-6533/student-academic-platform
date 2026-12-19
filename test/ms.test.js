// Microsoft/OneDrive connector and assignment documents, against the built-in sample drive.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

process.env.MS_MOCK = '1';
const cwd = process.cwd();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sap-ms-'));
process.chdir(dir);
after(() => { process.chdir(cwd); fs.rmSync(dir, { recursive: true, force: true }); });
fs.mkdirSync('docs');
fs.writeFileSync('docs/main.html', 'test');
global.fetch = async (url) => {
  if (new URL(url).pathname.endsWith('/me')) return Response.json({ uid: 9 });
  throw Error('no network in tests: ' + url);
};

const { handle } = await import('../server.js');
const auth = await import('../lib/auth.js');
const store = await import('../lib/store.js');
const { blankDocx } = await import('../lib/docx.js');
const creds = { key: 'synthetic', secret: 'synthetic' };
store.putUser('student', { uid: 9 });
store.putUser('other', { uid: 10 });
const token = auth.newSession('student', creds);
const token2 = auth.newSession('student', creds); // same student, another device
const otherToken = auth.newSession('other', creds);

async function call(method, url, body, owner = token) {
  const chunks = body ? [Buffer.from(JSON.stringify(body))] : [];
  const req = Object.assign(Readable.from(chunks), { method, url, socket: { remoteAddress: 'local' }, headers: { authorization: 'Bearer ' + owner, host: 'localhost' } });
  let status, data, headers = {};
  await handle(req, { setHeader() {}, writeHead(n, h = {}) { status = n; headers = h; }, end(raw) { try { data = raw ? JSON.parse(raw) : null; } catch { data = String(raw); } } });
  return { status, data, headers };
}
const A = { sectionId: 111, assignmentId: 222 };

test('config says Microsoft is on in test mode', async () => {
  const r = await call('GET', '/api/config');
  assert.deepEqual(r.data.microsoft, { enabled: true, mock: true, calendar: true });
});

test('paste any https link; list; remove', async () => {
  const r = await call('POST', '/api/me/links', { ...A, url: 'https://notability.com/n/abc123' });
  assert.equal(r.status, 200);
  assert.equal(r.data.link.kind, 'url');
  assert.equal(r.data.link.name, 'Notability note');
  const again = await call('POST', '/api/me/links', { ...A, url: 'https://notability.com/n/abc123' });
  assert.equal(again.data.link.id, r.data.link.id, 'same link is not added twice');
  const list = await call('GET', '/api/me/links');
  assert.equal(list.data.links['111:222'].length, 1);
  assert.deepEqual((await call('GET', '/api/me/links', null, otherToken)).data.links, {}, 'links are per student');
  for (const url of ['http://example.com', 'javascript:alert(1)', 'not a url', 'https://user:pw@example.com/']) {
    assert.equal((await call('POST', '/api/me/links', { ...A, url })).status, 400, url);
  }
  assert.equal((await call('POST', '/api/me/links', { sectionId: 'x', assignmentId: 2, url: 'https://a.example' })).status, 400);
  assert.equal((await call('DELETE', '/api/me/links', { ...A, linkId: r.data.link.id })).data.removed, true);
  assert.equal((await call('GET', '/api/me/links')).data.links['111:222'], undefined);
});

test('OneDrive needs connecting first', async () => {
  assert.equal((await call('GET', '/api/me/ms')).data.connected, false);
  assert.equal((await call('GET', '/api/me/ms/files')).status, 409);
  assert.equal((await call('POST', '/api/me/ms/create', { ...A, title: 'Lab', course: 'Biology' })).status, 409);
});

async function connect(owner = token) {
  const start = await call('POST', '/api/me/ms/start', { returnTo: 'http://localhost/main.html' }, owner);
  assert.equal(start.status, 200);
  const cb = await call('GET', new URL(start.data.url, 'http://localhost').pathname + new URL(start.data.url, 'http://localhost').search, null, 'none');
  assert.equal(cb.status, 302);
  const handoff = new URLSearchParams(cb.headers.Location.split('#')[1]).get('ms_handoff');
  assert.ok(handoff);
  return handoff;
}

test('sign-in hand-off only works for the session that started it, once', async () => {
  const handoff = await connect(token);
  assert.equal((await call('POST', '/api/me/ms/finish', { handoff }, otherToken)).status, 400, 'other student');
  const handoff2 = await connect(token);
  assert.equal((await call('POST', '/api/me/ms/finish', { handoff: handoff2 }, token2)).status, 400, 'same student, other device');
  const handoff3 = await connect(token);
  const ok = await call('POST', '/api/me/ms/finish', { handoff: handoff3 });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.connected, true);
  assert.equal((await call('POST', '/api/me/ms/finish', { handoff: handoff3 })).status, 400, 'used once');
  assert.equal((await call('GET', '/api/me/ms')).data.connected, true);
  assert.equal((await call('GET', '/api/me/ms', null, token2)).data.connected, false, 'each device connects on its own');
});

test('browse, search, create a Word document and pick a file', async () => {
  const root = await call('GET', '/api/me/ms/files');
  assert.deepEqual(root.data.items.map((i) => i.name), ['Notability', 'School', 'Resume.docx']);
  const school = root.data.items.find((i) => i.name === 'School');
  const inSchool = await call('GET', '/api/me/ms/files?folder=' + school.id);
  assert.ok(inSchool.data.items.some((i) => i.name === 'Biology' && i.kind === 'folder'));
  assert.equal((await call('GET', '/api/me/ms/files?folder=../../etc')).status, 400);
  const found = await call('GET', '/api/me/ms/files?q=unit 7');
  assert.equal(found.data.items[0].name, '2026 Unit 7 Note Outline copy.docx');

  const made = await call('POST', '/api/me/ms/create', { ...A, title: 'Lab: Photosynthesis / Part 2', course: 'Biology' });
  assert.equal(made.status, 200);
  assert.equal(made.data.item.name, 'Lab Photosynthesis Part 2.docx');
  assert.equal(made.data.link.via, 'created');
  const made2 = await call('POST', '/api/me/ms/create', { ...A, title: 'Lab: Photosynthesis / Part 2', course: 'Biology' });
  assert.equal(made2.data.item.name, 'Lab Photosynthesis Part 2 1.docx', 'existing name is not overwritten');

  const pick = await call('POST', '/api/me/links', { ...A, itemId: found.data.items[0].id });
  assert.equal(pick.data.link.via, 'picked');
  assert.equal((await call('POST', '/api/me/links', { ...A, itemId: school.id })).status, 400, 'folders cannot be linked');
  const pasted = await call('POST', '/api/me/links', { ...A, url: found.data.items[0].webUrl });
  assert.equal(pasted.data.link.id, pick.data.link.id, 'pasting the link of a linked OneDrive file finds the same file');
  assert.equal((await call('GET', '/api/me/links')).data.links['111:222'].length, 3);

  await call('POST', '/api/me/ms/disconnect');
  assert.equal((await call('GET', '/api/me/ms/files')).status, 409);
  assert.equal((await call('GET', '/api/me/links')).data.links['111:222'].length, 3, 'links stay after disconnecting');
});

test('blank .docx is a valid zip with the title escaped', () => {
  const buf = blankDocx('A <b> & "q"');
  assert.equal(buf.readUInt32LE(0), 0x04034b50);
  const end = buf.length - 22;
  assert.equal(buf.readUInt32LE(end), 0x06054b50);
  assert.equal(buf.readUInt16LE(end + 10), 3);
  const text = buf.toString('utf8');
  assert.ok(text.includes('A &lt;b&gt; &amp; &quot;q&quot;'));
  if (zlib.crc32) { // check each stored file's checksum
    let off = 0;
    for (let i = 0; i < 3; i++) {
      const size = buf.readUInt32LE(off + 18), nameLen = buf.readUInt16LE(off + 26);
      const data = buf.subarray(off + 30 + nameLen, off + 30 + nameLen + size);
      assert.equal(zlib.crc32(data), buf.readUInt32LE(off + 14));
      off += 30 + nameLen + size;
    }
  }
});

test('OAuth account deletion invalidates Microsoft handoffs and cannot resurrect links after a late Graph response',async t=>{
  const {MockGraph}=await import('../lib/msgraph.js');
  const session=()=>auth.newSession('schoology:9',{token:'fixture',tokenSecret:'fixture'});
  const first=session(), second=session();
  const handoff=await connect(first);
  assert.equal((await call('POST','/api/me/ms/finish',{handoff},first)).status,200);
  const start=await call('POST','/api/me/ms/start',{},second);
  const callback=new URL(start.data.url,'http://localhost');
  const made=await call('POST','/api/me/ms/create',{...A,title:'Sample'},first);
  assert.equal(made.status,200);
  const original=MockGraph.prototype.item;
  t.mock.method(MockGraph.prototype,'item',async function(id) {
    const result=await original.call(this,id);
    assert.equal((await call('DELETE','/api/me',{confirm:'DELETE'},second)).status,200);
    return result;
  });
  const late=await call('POST','/api/me/links',{...A,itemId:made.data.item.id},first);
  assert.equal(late.status,401);
  const after=await call('GET',callback.pathname+callback.search,null,'none');
  assert.doesNotMatch(after.headers.Location,/ms_handoff/);
  const fresh=session();
  assert.deepEqual((await call('GET','/api/me/links',null,fresh)).data.links,{});
  assert.equal((await call('GET','/api/me/ms',null,fresh)).data.connected,false);
  assert.equal((await call('GET','/api/me/links')).data.links['111:222'].length,3);
});

test('Microsoft redirect must still belong to a live session on callback',async()=>{
  const device=auth.newSession('student',creds);
  const start=await call('POST','/api/me/ms/start',{},device);
  const url=new URL(start.data.url,'http://localhost');
  await call('POST','/api/logout',{},device);
  const callback=await call('GET',url.pathname+url.search,null,'none');
  assert.doesNotMatch(callback.headers.Location,/ms_handoff/);
  assert.match(callback.headers.Location,/ms_error/);
});

test('Outlook sample events: connected devices only, checked dates, cancelled ones left out', async () => {
  const at = (from, to, owner) => call('GET', `/api/me/ms/calendar?from=${from}&to=${to}`, null, owner);
  assert.equal((await call('GET', '/api/config')).data.microsoft.calendar, true);
  const device = auth.newSession('student', creds);
  assert.equal((await at('2026-12-01', '2026-12-31', device)).data.code, 'ms_signed_out');
  assert.equal((await call('POST', '/api/me/ms/finish', { handoff: await connect(device) }, device)).status, 200);
  const r = await at('2026-12-01', '2026-12-31', device);
  assert.ok(r.data.connectionId);
  assert.equal(r.data.connectionId, (await call('GET', '/api/me/ms', null, device)).data.connectionId);
  assert.equal(r.data.partial, false);
  const titles = new Set(r.data.events.map((e) => e.title));
  assert.deepEqual([...titles].sort(), ['Book drive', 'Counselor meeting', 'Math tutoring', 'Robotics club']);
  const club = r.data.events.find((e) => e.startAt === Date.parse('2026-12-15T15:00:00-05:00'));
  assert.deepEqual([club.title, club.location, club.repeats, club.capabilities.edit], ['Robotics club', 'Room 214', true, false]);
  const drive = r.data.events.find((e) => e.allDay);
  assert.deepEqual([drive.startAt, drive.endAt], ['2026-12-16', '2026-12-18']);
  const summer = await at('2027-03-16', '2027-03-16', device); // daylight saving time
  assert.ok(summer.data.events.some((e) => e.startAt === Date.parse('2027-03-16T15:00:00-04:00')));
  for (const [from, to] of [['2026-12-31', '2026-12-01'], ['2026-12-01', '2027-03-01'], ['2026-02-30', '2026-03-01'], ['', ''], ['x', '2026-12-01']])
    assert.equal((await at(from, to, device)).status, 400, from + ' ' + to);
  await call('POST', '/api/me/ms/disconnect', {}, device);
  assert.equal((await at('2026-12-01', '2026-12-31', device)).status, 409);
  const again = await call('POST', '/api/me/ms/finish', { handoff: await connect(device) }, device);
  assert.ok(again.data.connectionId);
  assert.notEqual(again.data.connectionId, r.data.connectionId);
});

test('Outlook rows: odd ones are reported, never guessed', async () => {
  const { shapeEvents } = await import('../lib/outlook.js');
  const t = (dateTime, timeZone = 'UTC') => ({ dateTime, timeZone });
  const ok = { id: 'a', subject: ' Club\n', start: t('2026-12-15T20:00:00.0000000'), end: t('2026-12-15T21:00:00.0000000'), webLink: 'https://outlook.office365.com/owa/?x=1' };
  const good = shapeEvents([ok, { ...ok, id: 'b', subject: null, end: ok.start }, { ...ok, id: 'c', isCancelled: true }]);
  assert.equal(good.partial, false);
  assert.deepEqual(good.events.map((e) => [e.title, e.point, e.url]), [['Club', false, 'https://outlook.office365.com/owa/?x=1'], ['—', true, 'https://outlook.office365.com/owa/?x=1']]);
  for (const bad of [{ ...ok, id: '' }, { ...ok, start: t('soon') }, { ...ok, start: t('2026-12-15T20:00:00', 'Eastern Standard Time') },
    { ...ok, end: t('2026-12-15T19:00:00') }, { ...ok, isAllDay: true }, null]) {
    assert.deepEqual(shapeEvents([bad]), { events: [], partial: true });
  }
  for (const webLink of ['javascript:alert(1)', 'https://outlook.com.evil.example/', 'http://outlook.com/'])
    assert.equal(shapeEvents([{ ...ok, webLink }]).events[0].url, null);
  assert.equal(shapeEvents([ok], false).partial, true, 'a list that was cut off');
});

test('the calendar permission is asked only when it is turned on', async () => {
  const { msConfig, authorizeUrl } = await import('../lib/msgraph.js');
  const scope = (extra) => new URL(authorizeUrl(msConfig({ MS_CLIENT_ID: 'a', MS_CLIENT_SECRET: 'b', ...extra }), 'https://x.example/', 's', 'v')).searchParams.get('scope');
  assert.doesNotMatch(scope({}), /Calendars/);
  assert.match(scope({ MS_CALENDAR: '1' }), / Calendars\.ReadBasic$/);
});
