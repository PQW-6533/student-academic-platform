// Hostile and malformed requests: every one must get a clean 4xx and leave the server working.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const cwd = process.cwd();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sap-guard-'));
process.chdir(dir);
after(() => { process.chdir(cwd); fs.rmSync(dir, { recursive: true, force: true }); });
fs.mkdirSync('docs');
fs.writeFileSync('docs/main.html', '<p>main</p>');
fs.writeFileSync('docs/other.html', '<p>other</p>');
fs.writeFileSync('docs/.secret', 'hidden');
let upstream = 0;
global.fetch = async (url) => {
  upstream++;
  if (new URL(url).pathname.endsWith('/me')) return Response.json({ uid: 9 });
  throw Error('unexpected upstream call in guard tests: ' + url);
};

const { handle } = await import('../server.js');
const auth = await import('../lib/auth.js');
const store = await import('../lib/store.js');
const { clientIp, uploadName, checkJsonShape } = await import('../lib/guard.js');
store.putUser('student', { uid: 9 });
const token = auth.newSession('student', { key: 'synthetic', secret: 'synthetic' });

async function call(method, url, body, headers = {}) {
  const chunks = body == null ? [] : [Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))];
  const req = Object.assign(Readable.from(chunks), { method, url, socket: { remoteAddress: '203.0.113.5' }, headers: { authorization: 'Bearer ' + token, ...headers } });
  let status, data, head = {};
  await handle(req, { setHeader() {}, writeHead(n, h = {}) { status = n; head = h; }, end(raw) { try { data = JSON.parse(raw); } catch { data = String(raw ?? ''); } } });
  return { status, data, head };
}
const stillWorks = async () => assert.equal((await call('GET', '/api/me/links')).status, 200);

test('request line: odd methods, long or control-character addresses', async () => {
  for (const m of ['PUT', 'PATCH', 'TRACE', 'CONNECT', 'PROPFIND']) assert.equal((await call(m, '/api/me/links')).status, 405, m);
  assert.equal((await call('GET', '/api/me/links?x=' + 'a'.repeat(3000))).status, 414);
  assert.equal((await call('GET', '/api/me/links\u0000')).status, 400);
  assert.equal((await call('POST', '/main.html')).status, 405, 'static files are read-only');
  await stillWorks();
});

test('bodies must be JSON of a sane shape', async () => {
  const link = { sectionId: 1, assignmentId: 2, url: 'https://a.example/' };
  assert.equal((await call('POST', '/api/me/links', 'sectionId=1', { 'content-type': 'application/x-www-form-urlencoded' })).status, 415);
  assert.equal((await call('POST', '/api/me/links', JSON.stringify(link), { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await call('POST', '/api/me/links', '{not json', { 'content-type': 'application/json' })).status, 400);
  assert.equal((await call('POST', '/api/me/links', Buffer.from([0xff, 0xfe, 0x00]))).status, 400, 'invalid UTF-8');
  let deep = {}; for (let i = 0; i < 50; i++) deep = { a: deep };
  assert.equal((await call('POST', '/api/me/links', { ...link, name: deep })).status, 400);
  assert.equal((await call('POST', '/api/me/links', '{"__proto__":{"admin":true},"sectionId":1}')).status, 400);
  assert.equal(({}).admin, undefined, 'no prototype pollution');
  assert.equal((await call('POST', '/api/me/links', { ...link, extra: 1 })).status, 400, 'unknown field');
  assert.equal((await call('POST', '/api/me/links', { ...link, name: 'x'.repeat(5000) })).status, 400, 'too long');
  assert.equal((await call('POST', '/api/me/links', { ...link, name: 'bad\u0007name' })).status, 400, 'control characters');
  assert.equal((await call('POST', '/api/me/links', { ...link, sectionId: '1; DROP TABLE' })).status, 400, 'IDs are digits only');
  assert.equal((await call('POST', '/api/me/links', 'x'.repeat(40_000))).status, 413, 'oversized body');
  assert.equal((await call('POST', '/api/me/links', link, { 'content-type': 'application/json; charset=utf-8' })).status, 200);
  await stillWorks();
});

test('sign-up and sign-in fields are checked before anything else happens', async () => {
  const before = upstream;
  for (const body of [
    { username: 'ok-name', key: 'abcdefgh1', secret: 'abcdefgh1', password: 'x'.repeat(500) },
    { username: 'ok-name', key: 'not a key!', secret: 'abcdefgh1', password: 'longenough' },
    { username: 'ok-name', key: 'abcdefgh1', secret: 'abcdefgh1', password: 'longenough', role: 'admin' },
    { username: ['ok-name'], key: 'abcdefgh1', secret: 'abcdefgh1', password: 'longenough' },
  ]) assert.equal((await call('POST', '/api/users', body)).status, 400, JSON.stringify(body).slice(0, 60));
  assert.equal(upstream, before, 'bad sign-ups never reach Schoology');
  for (const body of [{ username: { $ne: '' }, password: 'x' }, { username: 'student', password: 'x', isAdmin: true }, {}])
    assert.equal((await call('POST', '/api/login', body)).status, 401, 'login gives one generic answer');
});

test('uploads: programs and scripts are refused by name and by content', async () => {
  const up = (name, bytes) => call('POST', '/api/me/upload', bytes, { 'x-filename': encodeURIComponent(name), 'content-type': 'application/octet-stream' });
  for (const name of ['virus.exe', 'run.BAT', 'x.ps1', 'thing.js', 'a.vbs', 'setup.msi', '..', 'a'.repeat(300) + '.pdf'])
    { const st = (await up(name, Buffer.from('hello'))).status; assert.ok([400, 415].includes(st), name + ' -> ' + st); }
  assert.equal((await up('homework.pdf', Buffer.from('MZ\u0090\u0000 program'))).status, 415, 'Windows program renamed to .pdf');
  assert.equal((await up('notes.docx', Buffer.from([0x7f, 0x45, 0x4c, 0x46, 1]))).status, 415, 'Linux program renamed');
  assert.equal((await up('script.txt', Buffer.from('#!/bin/sh\nrm -rf /'))).status, 415);
  assert.equal((await up('empty.pdf', Buffer.alloc(0))).status, 400);
  assert.equal((await call('POST', '/api/me/upload', Buffer.from('x'), { 'x-filename': '%E0%A4%A' })).status, 400, 'broken name encoding');
  assert.equal(uploadName('My essay (final).docx'), 'My essay (final).docx');
  await stillWorks();
});

test('static files: hidden files hidden, security headers on, strict script policy on the main page', async () => {
  assert.equal((await call('GET', '/.secret')).status, 404);
  const main = await call('GET', '/main.html');
  assert.equal(main.status, 200);
  assert.match(main.head['Content-Security-Policy'], /script-src 'self';/);
  assert.match(main.head['Content-Security-Policy'], /frame-ancestors 'none'/);
  assert.equal(main.head['X-Frame-Options'], 'DENY');
  assert.equal(main.head['X-Content-Type-Options'], 'nosniff');
  const api = await call('GET', '/api/me/links');
  assert.equal(api.head['Referrer-Policy'], 'no-referrer');
  assert.equal(api.head['Cache-Control'], 'no-store');
});

test('per-client request limit, and the real client behind Tailscale Funnel', async () => {
  assert.equal(clientIp({ socket: { remoteAddress: '127.0.0.1' }, headers: { 'x-forwarded-for': '1.2.3.4, 198.51.100.7' } }), '198.51.100.7');
  assert.equal(clientIp({ socket: { remoteAddress: '203.0.113.9' }, headers: { 'x-forwarded-for': '1.2.3.4' } }), '203.0.113.9', 'only a local proxy is trusted');
  assert.equal(clientIp({ socket: { remoteAddress: '127.0.0.1' }, headers: { 'x-forwarded-for': '<script>' } }), '127.0.0.1');
  let limitedAt = 0;
  for (let i = 1; i <= 700 && !limitedAt; i++) if ((await call('GET', '/api/me/links')).status === 429) limitedAt = i;
  assert.ok(limitedAt > 500 && limitedAt <= 601, 'limited at ' + limitedAt);
});

test('JSON shape checker limits', () => {
  assert.throws(() => checkJsonShape({ list: Array(1001).fill(0) }));
  assert.doesNotThrow(() => checkJsonShape({ a: [1, 2, { b: 'c' }] }));
});
