// Student Academic Platform: zero-dependency Node server.
//   GET    /api/oauth/start?return=URL  "Sign in with Schoology" -> Schoology -> /api/oauth/callback -> URL#sap_token=...
//   POST   /api/users       {username, key, secret, password}  connect Schoology + set password -> {token}
//   POST   /api/login       {username, password}               -> {token}
//   POST   /api/logout      (Bearer token)
//   GET    /api/me/summary  (Bearer token)  courses, assignments, grades from Schoology
//   POST   /api/me/upload   raw file, X-Filename header  -> {id}   (Schoology temporary file)
//   POST   /api/me/submit   {sectionId, assignmentId, fileIds | text}  turn in homework
//   GET    /api/me/account  current sign-in method and account name
//   DELETE /api/me          {password} or OAuth {confirm:"DELETE"}  erase site data
// Everything else is served from ./docs (main.html is the page).
import { resolveAccount } from './lib/account.js';
import { publicCalendar, startPublicCalendars } from './lib/public-calendar.js';
import { calendarRequest } from './lib/ical.js';
import { workspace, WorkspaceError } from './lib/workspace.js';
import { buildSummary } from './lib/summary.js';
import { submitOnce, hasSubmission } from './lib/submission.js';
import { pathToFileURL } from 'node:url';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Schoology, SchoologyError, validId, requestToken, authorizeUrl, accessToken } from './lib/schoology.js';
import { build, latestRelease } from './lib/version.js';
import { getUser, putUser, deleteUser, normalize, validUsername } from './lib/store.js';
import { saveAccountKeys, unlockKeys, removeKeys, dropOldKeyFile } from './lib/vault.js';
import { MIN_PASSWORD, hashPassword, checkPassword, lockedFor, noteFail, clearFails, newSession, sessionUser, endSession, endAllSessions, sessionSecret, setSessionSecret, sessionId, sessionActive } from './lib/auth.js';
import { msConfig, newVerifier, authorizeUrl as msAuthorizeUrl, exchangeCode, Graph, MockGraph, GraphError, safeName } from './lib/msgraph.js';
import { eventRange, shapeEvents } from './lib/outlook.js';
import { courseFolder, myResources, assignmentFiles, clearMaterials } from './lib/materials.js';
import { scrubBackups, flushDeleted } from './lib/db.js';
import { InputError, clientIp, checkRequestLine, checkJsonType, checkJsonShape, fields, rules, uploadName, uploadType, uploadBytes, securityHeaders } from './lib/guard.js';
import { listLinks, addLink, removeLink, removeAllLinks, linkKey, nameForUrl } from './lib/links.js';

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const PUBLIC = path.resolve('docs'); // also the GitHub Pages folder
const CACHE_MS = 60_000;
const cache = new Map();
const requests = new Map();
const budgets = new Map();
const identified = new Map(); // session hash -> until: Schoology confirmed whose key this is
const submitting = new Set();
const uploading = new Set();
const verified = new Map(); // username -> bounded, short-lived receipt evidence
function remember(username, item) {
  const entries = verified.get(username) || new Map();
  if (entries.size >= 200) entries.delete(entries.keys().next().value);
  entries.set(item, Date.now() + 3600_000);
  verified.set(username, entries);
}
function withReceipts(username, data) {
  const receipts = verified.get(username);
  if (!receipts) return data;
  const assignments = data.assignments.map(a => {
    const expires = receipts.get(a.sectionId + ':' + a.id);
    return expires > Date.now() ? { ...a, submission: 'confirmed' } : a;
  });
  return { ...data, assignments };
}

function limited(key, limit) {
  const now = Date.now();
  let entry = budgets.get(key);
  if (!entry || entry.until <= now) {
    entry = { count: 0, until: now + 60_000 };
    budgets.set(key, entry);
  }
  return ++entry.count > limit;
}
setInterval(() => {
  for (const [user, items] of verified) {
    for (const [key, until] of items) if (until <= Date.now()) items.delete(key);
    if (!items.size) verified.delete(user);
  }
  for (const [key, entry] of budgets) if (entry.until <= Date.now()) budgets.delete(key);
  for (const [key, until] of identified) if (until <= Date.now()) identified.delete(key);
  for (const [key, entry] of cache) if (Date.now() - entry.at > CACHE_MS) cache.delete(key);
}, 60000).unref();

function invalidate(username) {
  cache.delete(username);
  requests.delete(username);
}

// "Sign in with Schoology": the site's own Schoology API key acts as the app key.
// Keep it in the server's environment (.env), never in the repo.
const APP_KEY = process.env.SCHOOLOGY_APP_KEY || '';
const APP_SECRET = process.env.SCHOOLOGY_APP_SECRET || '';
const SCHOOLOGY_DOMAIN = process.env.SCHOOLOGY_DOMAIN || 'troyschools.schoology.com';
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/$/, ''); // e.g. https://zimaos-1.tail78c82d.ts.net
const pendingLogins = new Map(); // request token -> { tokenSecret, returnTo, exp }
// Microsoft (OneDrive/Word): MS_CLIENT_ID + MS_CLIENT_SECRET, or MS_MOCK=1 for the sample drive.
const MS = msConfig();
const msPending = new Map(); // state -> { username, session, verifier, returnTo, exp }
const msHandoffs = new Map(); // one-time id -> { username, session, state, tokens, exp }
// session -> { state, exp }: the sign-in this device started last. Anything older is refused at every
// step, and so is the last one after disconnecting or signing out.
const msLatest = new Map();
const msCurrent = (p) => Boolean(p) && msLatest.get(p.session)?.state === p.state;
/** Forget unfinished Microsoft sign-ins; ones waiting for Microsoft's answer are refused when it comes. */
function dropMs(match) {
  for (const m of [msPending, msHandoffs]) for (const [id, entry] of m) if (match(entry)) m.delete(id);
  for (const [session, entry] of msLatest) if (match({ ...entry, session })) msLatest.delete(session);
}
const msRedirect = (req) => (PUBLIC_URL || `http://${req.headers.host}`) + '/api/ms/callback';
const sweepMs = () => { const now = Date.now(); for (const m of [msPending, msHandoffs, msLatest]) for (const [k, v] of m) if (v.exp < now) m.delete(k); };
// Pages hosted elsewhere (GitHub Pages) may call this API from the browser.
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || 'https://pqw-6533.github.io').split(',').map((o) => o.trim()).filter(Boolean);

function cors(req, res) {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Filename');
    // Chrome's Private Network Access: lets a public https page reach a server on 127.0.0.1 / LAN.
    if (req.headers['access-control-request-private-network']) res.setHeader('Access-Control-Allow-Private-Network', 'true');
  }
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...securityHeaders(res.req) });
  res.end(JSON.stringify(body));
}

async function readJson(req, max = 30_000) {
  checkJsonType(req);
  const bytes = await readBytes(req, max);
  let value;
  try {
    const raw = new TextDecoder('utf-8', {fatal:true}).decode(bytes);
    value = JSON.parse(raw || '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
  } catch {
    throw new SchoologyError(400, 'Body must be JSON');
  }
  return checkJsonShape(value);
}

// Field rules for request bodies (see lib/guard.js). Unknown fields are refused.
const F = {
  username: [rules.text(80, { min: 1 }), true],
  password: [rules.text(200, { min: 1 }), true],
  key: [rules.text(100, { min: 8, pattern: /^\s*[A-Za-z0-9]+\s*$/ }), true],
  secret: [rules.text(100, { min: 8, pattern: /^\s*[A-Za-z0-9]+\s*$/ }), true],
  section: [rules.id(), true],
  assignment: [rules.id(), true],
};

function clientFor(creds, expectedUid) {
  const client = creds.token ? new Schoology(APP_KEY, APP_SECRET, creds.token, creds.tokenSecret) : new Schoology(creds.key, creds.secret);
  client.expectedUid = expectedUid;
  return client;
}

// Only send sign-in tokens back to this site or to pages allowed in ALLOWED_ORIGINS.
function safeReturn(req, raw) {
  try {
    const u = new URL(raw);
    const self = PUBLIC_URL || `http://${req.headers.host}`;
    if (u.origin === new URL(self).origin || ALLOWED_ORIGINS.includes(u.origin)) return u.origin + u.pathname;
  } catch {}
  return (PUBLIC_URL || '') + '/main.html';
}

function backTo(res, returnTo, params) {
  res.writeHead(302, { Location: returnTo + '#' + new URLSearchParams(params), 'Cache-Control': 'no-store' });
  res.end();
}

const MAX_UPLOAD = 25 * 1024 * 1024;

async function readBytes(req, max) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > max) throw new SchoologyError(413, 'Request too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function api(req, res, url) {
  const route = `${req.method} ${url.pathname.replace(/\/+$/, '')}`;

  if (route === 'GET /api/public/calendar') {
    if (url.searchParams.size) return send(res,400,{error:'Unexpected calendar parameters'});
    return send(res,200,publicCalendar.snapshot());
  }
  if (route === 'GET /api/public/school-day') {
    const date=url.searchParams.get('date');
    if (url.searchParams.size!==1 || !globalThis.Academic.validDay(date)) return send(res,400,{error:'Invalid school date'});
    return send(res,200,publicCalendar.day(date));
  }
  if (route === 'GET /api/version') return send(res,200,build);
  if (route === 'GET /api/version/latest') return send(res,200,await latestRelease());
  if (route === 'GET /api/config') {
    return send(res, 200, { build, schoologySignIn: Boolean(APP_KEY && APP_SECRET), schoologyDomain: SCHOOLOGY_DOMAIN, microsoft: { enabled: MS.enabled, mock: MS.mock, calendar: MS.enabled && MS.calendar } });
  }

  // "Sign in with Schoology", step 1: get a request token and send the browser to Schoology.
  // Schoology itself handles the school Microsoft login; this site never sees that password.
  if (route === 'GET /api/oauth/start') {
    const returnTo = safeReturn(req, url.searchParams.get('return') || '');
    if (!APP_KEY || !APP_SECRET) return backTo(res, returnTo, { sap_error: 'Sign in with Schoology is not set up on this server yet' });
    const now = Date.now();
    for (const [k, v] of pendingLogins) if (v.exp < now) pendingLogins.delete(k);
    const callback = (PUBLIC_URL || `http://${req.headers.host}`) + '/api/oauth/callback';
    const rt = await requestToken(APP_KEY, APP_SECRET, callback);
    pendingLogins.set(rt.token, { tokenSecret: rt.tokenSecret, returnTo, exp: now + 15 * 60_000 });
    console.log(new Date().toISOString(), 'oauth start');
    res.writeHead(302, { Location: authorizeUrl(SCHOOLOGY_DOMAIN, rt.token, callback), 'Cache-Control': 'no-store' });
    return res.end();
  }

  // Microsoft sends the browser back here after the student signs in. The tokens wait (in memory,
  // 5 minutes) for the page to collect them with its own session: POST /api/me/ms/finish.
  if (route === 'GET /api/ms/callback') {
    sweepMs();
    const state = url.searchParams.get('state') || '';
    const pending = msPending.get(state);
    msPending.delete(state);
    if (!pending || !msCurrent({ ...pending, state })) return backTo(res, pending?.returnTo || safeReturn(req, ''), { ms_error: 'Microsoft sign-in took too long or was cancelled. Please try again.' });
    const err = url.searchParams.get('error');
    if (err) {
      const msg = /AADSTS65001|consent|admin/i.test(url.searchParams.get('error_description') || '') || err === 'access_denied'
        ? 'Your school needs to approve this app before you can connect Microsoft.' : 'Microsoft sign-in was cancelled.';
      return backTo(res, pending.returnTo, { ms_error: msg });
    }
    try {
      const tokens = MS.mock ? { access: 'mock', refresh: 'mock', exp: Date.now() + 3600_000 }
        : await exchangeCode(MS, url.searchParams.get('code') || '', msRedirect(req), pending.verifier);
      if (!msCurrent({ ...pending, state }) || !sessionActive(pending.session, pending.username))
        return backTo(res, pending.returnTo, { ms_error:'Microsoft sign-in expired. Please try again.' });
      const id = crypto.randomBytes(18).toString('base64url');
      msHandoffs.set(id, { username: pending.username, session: pending.session, state, tokens, exp: Date.now() + 5 * 60_000 });
      return backTo(res, pending.returnTo, { ms_handoff: id });
    } catch {
      return backTo(res, pending.returnTo, { ms_error: 'Microsoft sign-in failed. Please try again.' });
    }
  }

  // Step 2: Schoology sends the browser back here after the student approves.
  if (route === 'GET /api/oauth/callback') {
    const rtoken = url.searchParams.get('oauth_token') || '';
    const pending = pendingLogins.get(rtoken);
    console.log(new Date().toISOString(), 'oauth callback', pending ? 'matched' : 'unknown token', 'params:', [...url.searchParams.keys()].join(','));
    pendingLogins.delete(rtoken);
    if (!pending || pending.exp < Date.now()) return backTo(res, safeReturn(req, ''), { sap_error: 'Sign-in took too long or was cancelled. Please try again.' });
    try {
      const at = await accessToken(APP_KEY, APP_SECRET, rtoken, pending.tokenSecret, url.searchParams.get('oauth_verifier') || '');
      const creds = { token: at.token, tokenSecret: at.tokenSecret };
      const me = await clientFor(creds).me();
      const username = `schoology:${me.uid || me.id}`;
      cache.delete(username);
      return backTo(res, pending.returnTo, { sap_token: newSession(username, creds), sap_user: username, sap_name: me.name_display || '' });
    } catch (e) {
      console.error(e);
      return backTo(res, pending.returnTo, { sap_error: 'Schoology sign-in failed. Please try again.' });
    }
  }

  // Connect (or reconnect) a Schoology key and set the account password.
  if (['POST /api/users','POST /api/login'].includes(route) && limited(clientIp(req) + route, 30))
    return send(res, 429, {error:'Try again later'});
  if (route === 'POST /api/users') {
    const { username: rawName, key, secret, password } = fields(await readJson(req), { username: F.username, key: F.key, secret: F.secret, password: F.password });
    const username = normalize(rawName);
    if (!validUsername(username)) return send(res, 400, { error: 'Username: 2-40 letters, numbers, . _ -' });
    if (typeof key !== 'string' || typeof secret !== 'string' || !key.trim() || !secret.trim()) return send(res, 400, { error: 'Consumer key and secret are both required' });
    if (typeof password !== 'string' || password.length < MIN_PASSWORD) return send(res, 400, { error: `Password must be at least ${MIN_PASSWORD} characters` });
    if (password.length > 200) return send(res, 400, { error: 'Password is too long (200 characters at most)' });
    const creds = { key: key.trim(), secret: secret.trim() };
    let me;
    try {
      me = await new Schoology(creds.key, creds.secret).me();
    } catch (e) {
      return send(res, 400, { error: 'Schoology did not accept that key and secret' });
    }
    const uid = String(me.uid || me.id);
    // The username stays with the Schoology account that made it: reconnecting
    // (e.g. forgot password) only works with a key for that same Schoology user.
    const existing = getUser(username);
    if (existing && (!validId(existing.uid) || String(existing.uid) !== uid)) return send(res, 409, { error: 'That username belongs to a different Schoology account' });
    const pw = hashPassword(password);
    endAllSessions(username);
    dropMs((m) => m.username === username);
    saveAccountKeys(username, password, creds, () =>
      putUser(username, { uid, name: me.name_display, pw, savedAt: new Date().toISOString() }));
    scrubBackups(username); dropOldKeyFile(username); // the old backup would keep the replaced key and password
    verified.delete(username);
    clearFails(username);
    invalidate(username);
    return send(res, 201, { username, name: me.name_display, token: newSession(username, creds) });
  }

  if (route === 'POST /api/login') {
    let rawName, password;
    try { ({ username: rawName, password } = fields(await readJson(req), { username: F.username, password: F.password })); }
    catch (e) { if (e instanceof InputError && e.status === 400) return send(res, 401, { error: 'Wrong username or password' }); throw e; }
    const username = normalize(rawName);
    const wait = lockedFor(username);
    if (wait) return send(res, 429, { error: `Too many wrong passwords. Try again in ${Math.ceil(wait / 60)} min.` });
    if (!validUsername(username) || typeof password !== 'string')
      return send(res,401,{error:'Wrong username or password'});
    const record = getUser(username);
    if (record && !validId(record.uid)) return send(res, 409, { error: 'Account identity unavailable' });
    if (record && !record.pw) return send(res, 403, { error: 'This account has no password yet. Connect again below with your Schoology key and secret to set one.', code: 'no_password' });
    if (!record || !checkPassword(password, record.pw)) {
      if (record) noteFail(username);
      return send(res, 401, { error: 'Wrong username or password' });
    }
    clearFails(username);
    let creds;
    if (record.key && record.secret) {
      // Older account with the key stored in plain text: move it into the encrypted file now.
      creds = { key: record.key, secret: record.secret };
      const { key, secret, ...rest } = record;
      saveAccountKeys(username, password, creds, () => putUser(username, rest));
      scrubBackups(username); dropOldKeyFile(username); // its backup holds the same key in plain text
    } else {
      creds = unlockKeys(username, password);
    }
    if (!creds) return send(res, 409, { error: 'Your saved Schoology key is missing. Connect again below with your key to restore it.', code: 'no_keys' });
    return send(res, 200, { username, name: record.name, token: newSession(username, creds) });
  }

  if (route === 'POST /api/logout') {
    const ended = sessionId(req);
    const closing = endSession(req);
    if (closing) dropMs((m) => m.session === ended);
    if (closing) invalidate(closing);
    return send(res, 200, { ok: true });
  }

  // Everything below needs a signed-in user.
  const session = sessionUser(req);
  const account = resolveAccount(session);
  const signedOut = () => send(res, 401, { error: 'Please sign in again', code: 'signed_out' });
  if (!account) return signedOut();
  const {username, record, owner, method, subject} = account;
  const viaSchoology = method === 'oauth';
  const active = () => sessionUser(req)?.username === username;

  if (route === 'GET /api/me/account') return send(res, 200, {username,method});
  if (route === 'POST /api/me/calendar') {
    if (limited(username + ':calendar', 30)) return send(res,429,{error:'Try again later'});
    const body = await readJson(req, 1_500_000);
    if (!active()) return signedOut();
    return send(res,200,calendarRequest(workspace(),owner,body));
  }
  if (route === 'GET /api/me/workspace') return send(res, 200, workspace().read(owner));
  if (route === 'POST /api/me/workspace') {
    const body = await readJson(req, 1_000_000);
    if (!active()) return signedOut();
    return send(res, 200, workspace().write(owner, body, subject));
  }

  // Summary. /api/me/summary answers once; /api/me/summary/stream sends one JSON line per stage
  // (grades first, then each course's assignments, then the finished summary) so the page can
  // show each part as soon as it arrives.
  if (route === 'GET /api/me/summary' || route === 'GET /api/me/summary/stream') {
    const streaming = route.endsWith('/stream');
    let started = false;
    const line = (body) => {
      if (!started) {
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
        started = true;
      }
      res.write(JSON.stringify(body) + '\n');
    };
    const reply = (status, body) => {
      if (!streaming) return send(res, status, body);
      if (!started) return send(res, status, body);
      line({ ...body, status }); // headers already sent: report the error as the last line
      return res.end();
    };
    const finish = (body) => (streaming ? (line(body), res.end()) : send(res, 200, body));
    const hit = cache.get(username);
    if (hit && !hit.stale && Date.now() - hit.at < CACHE_MS && !url.searchParams.has('refresh')) return finish(withReceipts(username, hit.data));
    if (hit) hit.stale = true;
    let job = requests.get(username);
    if (!job) {
      if (limited(username + ':summary', 12)) return reply(429, {error:'Refresh limit reached'});
      const client = clientFor(session.creds, record.uid);
      client.deadline = Date.now() + 50_000;
      const onPartial = streaming ? (partial) => { if (active()) line(withReceipts(username, partial)); } : null;
      job = buildSummary(client, viaSchoology ? null : { uid: record.uid, name: record.name }, onPartial);
      requests.set(username, job);
    }
    try {
      const data = await job;
      if (record.uid != null && String(data.user.uid) !== String(record.uid))
        return reply(409, {error:'Account identity changed'});
      if (!active()) return reply(401, { error: 'Please sign in again', code: 'signed_out' });
      if (requests.get(username) === job && data.sync.complete) cache.set(username, {at: Date.now(), data});
      return finish(withReceipts(username, data.sync.complete ? data : {
        ...data, sync: {...data.sync, lastSuccess: hit?.data.fetchedAt ?? null}
      }));
    } catch (e) {
      if (!streaming || !started) throw e;
      return reply(e.status || 502, { error: e.status === 409 ? 'Account identity changed' : 'Could not load from Schoology' });
    } finally {
      if (requests.get(username) === job) requests.delete(username);
    }
  }

  // Homework, step 1: upload one file (raw body; name in X-Filename) to Schoology's temporary storage.
  if (route === 'POST /api/me/upload') {
    if (limited(username + ':upload', 20)) return send(res,429,{error:'Upload limit reached'});
    const name = uploadName(req.headers['x-filename'] || 'file'); // refuses programs/scripts and odd names
    const type = uploadType(req.headers['content-type']);
    if (uploading.has(username) || uploading.size >= 4) return send(res,429,{error:'Upload in progress'});
    uploading.add(username);
    try {
      const bytes = await readBytes(req, MAX_UPLOAD);
      if (!active()) return signedOut();
      uploadBytes(bytes); // empty files and executables are refused
      const client = clientFor(session.creds, record.uid);
      await client.me();
      if (!active()) return signedOut();
      const id = await client.uploadFile(name, bytes, type, active);
      if (!id || !active()) return signedOut();
      return send(res, 200, { id, name });
    } finally {
      uploading.delete(username);
    }
  }

  if (route === 'GET /api/me/submission') {
    const section = url.searchParams.get('sectionId');
    const assignment = url.searchParams.get('assignmentId');
    if (!validId(section) || !validId(assignment)) return send(res,400,{error:'Missing assignment'});
    if (limited(username + ':verify', 20)) return send(res,429,{error:'Check limit reached'});
    const confirmed = await hasSubmission(clientFor(session.creds, record.uid), section, assignment);
    if (!active()) return signedOut();
    const item = section + ':' + assignment;
    if (confirmed) remember(username, item);
    else verified.get(username)?.delete(item);
    return send(res,200,{confirmed});
  }

  // Homework, step 2: turn in the uploaded files, or typed text, for one assignment.
  if (route === 'POST /api/me/submit') {
    const { sectionId, assignmentId, fileIds, text } = fields(await readJson(req, 900_000), {
      sectionId: F.section, assignmentId: F.assignment, fileIds: [rules.ids(20), false], text: [rules.text(200_000, { multiline: true }), false] });
    if (!validId(sectionId) || !validId(assignmentId)) return send(res, 400, { error: 'Missing assignment' });
    if (fileIds !== undefined && !Array.isArray(fileIds)) return send(res, 400, { error: 'Invalid file list' });
    if (fileIds?.length && text != null && text !== '') return send(res, 400, { error: 'Choose files or text' });
    const sgy = clientFor(session.creds, record.uid);
    if (limited(username + ':submit', 10)) return send(res,429,{error:'Submission limit reached'});
    let write;
    if (fileIds?.length) {
      if (!fileIds.every(validId)) return send(res,400,{error:'Bad file id'});
      write = () => sgy.submitFiles(sectionId, assignmentId, fileIds);
    } else if (typeof text === 'string' && text.trim()) {
      write = () => sgy.submitText(sectionId, assignmentId, text);
    } else return send(res,400,{ error:'Add a file or type your answer first' });
    const item = sectionId + ':' + assignmentId;
    // Different local usernames can refer to the same Schoology student.
    const key = subject.provider + ':' + subject.uid + '/' + item;
    if (submitting.has(key)) return send(res,409,{error:'Submission in progress'});
    submitting.add(key);
    try {
      const result = await submitOnce(sgy, String(sectionId), String(assignmentId), write, active);
      if (!active()) return signedOut();
      if (result.status === 'not_sent') {
        return send(res, 503, { ...result, error: 'Could not check previous submissions. Nothing was sent.' });
      }
      if (result.ok) remember(username, item);
      invalidate(username);
      return send(res, result.ok ? 200 : 202, result);
    } finally {
      submitting.delete(key);
    }
  }

  // Read-only Schoology data. Like homework, it is returned only if the key still belongs to this
  // student and the session is still open. The identity check runs alongside the request (it takes
  // ~2 s) and counts for 5 minutes in this session.
  const readSchoology = async (load) => {
    const client = clientFor(session.creds, record.uid);
    client.deadline = Date.now() + 50_000;
    const id = sessionId(req);
    const who = identified.get(id) > Date.now() ? null : client.me();
    who?.catch(() => {}); // awaited below
    let data;
    try { data = await load(client); }
    catch (e) { await who; throw e; } // a changed identity is the real reason; report it instead
    if (who) { await who; identified.set(id, Date.now() + 5 * 60_000); }
    return active() ? send(res, 200, data) : signedOut();
  };

  // Course materials: one folder at a time (folder 0 = the course's top level).
  if (route === 'GET /api/me/course/materials') {
    const section = url.searchParams.get('section') || '';
    const folder = url.searchParams.get('folder') || '0';
    if (!validId(section) || !(folder === '0' || validId(folder))) return send(res, 400, { error: 'Bad course or folder' });
    if (limited(username + ':materials', 60)) return send(res, 429, { error: 'Try again later' });
    return readSchoology((client) => courseFolder(client, owner, SCHOOLOGY_DOMAIN, section, folder));
  }
  // An assignment's attachments and the student's own turned-in files.
  if (route === 'GET /api/me/assignment/files') {
    const section = url.searchParams.get('sectionId') || '', assignment = url.searchParams.get('assignmentId') || '';
    if (!validId(section) || !validId(assignment)) return send(res, 400, { error: 'Bad assignment' });
    if (limited(username + ':materials', 60)) return send(res, 429, { error: 'Try again later' });
    return readSchoology((client) => assignmentFiles(client, String(record.uid), section, assignment));
  }
  // A file's Schoology download path -> a temporary link the browser can open.
  if (route === 'POST /api/me/file') {
    const { path: filePath } = fields(await readJson(req), { path: [rules.text(300, { min: 20 }), true] });
    if (limited(username + ':file', 60)) return send(res, 429, { error: 'Try again later' });
    if (!active()) return signedOut();
    return readSchoology(async (client) => ({ url: await client.fileLink(filePath) }));
  }
  // The student's own Schoology Resources.
  if (route === 'GET /api/me/resources') {
    if (limited(username + ':resources', 20)) return send(res, 429, { error: 'Try again later' });
    return readSchoology((client) => myResources(client, record.uid));
  }

  // --- Microsoft / OneDrive and documents linked to assignments ---
  // Each sign-in gets its own conn ID, kept with its tokens. Work started under one sign-in can then
  // never save to, or clear, a later one.
  const graph = () => { // null until this device connected Microsoft
    const first = MS.enabled ? sessionSecret(req, 'ms') : null;
    if (!first) return null;
    const read = () => { const now = sessionSecret(req, 'ms'); return now && now.conn === first.conn ? now : null; };
    const conn = { key: sessionId(req) + ':' + first.conn, read,
      save: (next, prev) => setSessionSecret(req, 'ms', { ...next, conn: first.conn },
        (now) => now?.conn === first.conn && now.refresh === prev.refresh && now.access === prev.access) };
    const g = MS.mock ? new MockGraph(username) : new Graph(MS, conn);
    // Public cache discriminator only. Never expose the session key or token material.
    g.connectionId = crypto.createHash('sha256').update(first.conn).digest('base64url');
    g.connected = () => Boolean(read());
    return g;
  };
  // Microsoft refused these tokens: forget them, unless they were refreshed or replaced meanwhile.
  const endMs = (g) => {
    const used = g.used;
    if (used) setSessionSecret(req, 'ms', null, (now) => now?.conn === used.conn && now.access === used.access && now.refresh === used.refresh);
  };
  const msGone = (error = 'Microsoft was disconnected') => (active() ? send(res, 409, { error, code: 'ms_signed_out' }) : signedOut());
  const msFail = (e, g) => {
    if (!(e instanceof GraphError)) throw e;
    if (!active()) return signedOut();
    if (e.status !== 401) return send(res, e.status, { error: e.message });
    if (g) endMs(g);
    return send(res, 409, { error: e.message, code: 'ms_signed_out' });
  };
  const assignmentRef = (b) => (validId(b.sectionId) && validId(b.assignmentId) ? linkKey(String(b.sectionId), String(b.assignmentId)) : null);

  if (route === 'GET /api/me/ms') {
    const g = graph();
    let account = null;
    if (g) { try { account = await g.me(); } catch (e) { if (!(e instanceof GraphError)) throw e; if (e.status === 401) endMs(g); } }
    if (!active()) return signedOut();
    if (g && !g.connected()) account = null;
    return send(res, 200, { enabled: MS.enabled, mock: MS.mock, connected: Boolean(account), connectionId: account ? g.connectionId : null, account });
  }
  if (route === 'POST /api/me/ms/start') {
    if (!MS.enabled) return send(res, 400, { error: 'Microsoft is not set up on this server yet' });
    if (limited(username + ':ms', 10)) return send(res, 429, { error: 'Try again later' });
    const { returnTo } = fields(await readJson(req), { returnTo: [rules.text(2000), false] });
    if (!active()) return signedOut();
    sweepMs();
    const state = crypto.randomBytes(18).toString('base64url');
    const verifier = newVerifier();
    dropMs((m) => m.session === sessionId(req)); // only the newest sign-in counts
    msLatest.set(sessionId(req), { state, username, exp: Date.now() + 20 * 60_000 }); // outlives both steps
    msPending.set(state, { username, session: sessionId(req), verifier, returnTo: safeReturn(req, String(returnTo || '')), exp: Date.now() + 10 * 60_000 });
    const target = MS.mock ? `${PUBLIC_URL}/api/ms/callback?state=${state}&code=mock` : msAuthorizeUrl(MS, msRedirect(req), state, verifier);
    return send(res, 200, { url: target });
  }
  if (route === 'POST /api/me/ms/finish') {
    const { handoff } = fields(await readJson(req), { handoff: [rules.text(64, { pattern: /^[\w-]+$/ }), true] });
    if (!active()) return signedOut();
    sweepMs();
    const h = msHandoffs.get(String(handoff || ''));
    msHandoffs.delete(String(handoff || ''));
    // Only the session that started the sign-in can collect it.
    if (!h || h.username !== username || h.session !== sessionId(req) || !msCurrent(h)) return send(res, 400, { error: 'Microsoft sign-in expired. Please try again.' });
    msLatest.delete(h.session);
    setSessionSecret(req, 'ms', { ...h.tokens, conn: crypto.randomBytes(12).toString('base64url') });
    const g = graph();
    try {
      const account = await g.me();
      return active() && g.connected() ? send(res, 200, { connected:true, account, connectionId:g.connectionId }) : msGone();
    } catch (e) { return msFail(e, g); }
  }
  if (route === 'POST /api/me/ms/disconnect') {
    dropMs((m) => m.session === sessionId(req));
    setSessionSecret(req, 'ms', null);
    return send(res, 200, { connected: false });
  }
  if (route === 'GET /api/me/ms/files') {
    const g = graph();
    if (!g) return send(res, 409, { error: 'Connect Microsoft first', code: 'ms_signed_out' });
    if (limited(username + ':msfiles', 60)) return send(res, 429, { error: 'Try again later' });
    const q = (url.searchParams.get('q') || '').trim().slice(0, 100);
    const folder = url.searchParams.get('folder') || 'root';
    if (!/^[\w!.-]{1,200}$/.test(folder)) return send(res, 400, { error: 'Bad folder' });
    try {
      const items = q ? await g.search(q) : await g.children(folder);
      return active() && g.connected() ? send(res, 200, { items }) : msGone();
    } catch (e) { return msFail(e, g); }
  }
  // Outlook events for the days on screen. Read every time, never stored.
  if (route === 'GET /api/me/ms/calendar') {
    if (!MS.calendar) return send(res, 404, { error: 'The Outlook calendar is not turned on here' });
    const g = graph();
    if (!g) return send(res, 409, { error: 'Connect Microsoft first', code: 'ms_signed_out' });
    const range = eventRange(url.searchParams.get('from'), url.searchParams.get('to'));
    if (!range) return send(res, 400, { error: 'Bad dates' });
    if (limited(username + ':mscalendar', 40)) return send(res, 429, { error: 'Try again later' });
    try {
      const { rows, complete } = await g.calendarView(range);
      return active() && g.connected() ? send(res, 200, { ...shapeEvents(rows, complete), connectionId:g.connectionId }) : msGone();
    } catch (e) { return msFail(e, g); }
  }
  if (route === 'POST /api/me/ms/create') {
    const g = graph();
    if (!g) return send(res, 409, { error: 'Connect Microsoft first', code: 'ms_signed_out' });
    if (limited(username + ':mscreate', 10)) return send(res, 429, { error: 'Try again later' });
    const b = fields(await readJson(req), { sectionId: F.section, assignmentId: F.assignment, title: [rules.text(300), false], course: [rules.text(200), false] });
    if (!active()) return signedOut();
    const key = assignmentRef(b);
    if (!key) return send(res, 400, { error: 'Bad assignment' });
    const title = String(b.title || '').slice(0, 200);
    try {
      const item = await g.createDocx(`School/${safeName(b.course, 60)}`, safeName(title) + '.docx', title);
      // The sign-in that made it must still be the connected one, or nothing is linked.
      if (!active() || !g.connected()) return msGone('Microsoft was disconnected. The document is in your OneDrive but was not linked.');
      const link = addLink(username, key, { kind: 'onedrive', itemId: item.id, name: item.name, webUrl: item.webUrl, via: 'created' });
      return send(res, 200, { link, item });
    } catch (e) { return msFail(e, g); }
  }
  if (route === 'GET /api/me/links') {
    return send(res, 200, { links: listLinks(username) });
  }
  if (route === 'POST /api/me/links') {
    if (limited(username + ':links', 30)) return send(res, 429, { error: 'Try again later' });
    const b = fields(await readJson(req), { sectionId: F.section, assignmentId: F.assignment, url: [rules.text(2000), false], name: [rules.text(200), false], itemId: [rules.text(200, { min: 1, pattern: /^[\w!.-]+$/ }), false] });
    if (!active()) return signedOut();
    const key = assignmentRef(b);
    if (!key) return send(res, 400, { error: 'Bad assignment' });
    const g = graph();
    try {
      if (b.itemId) { // picked from OneDrive
        if (!g) return send(res, 409, { error: 'Connect Microsoft first', code: 'ms_signed_out' });
        const item = await g.item(String(b.itemId).slice(0, 200));
        if (!active() || !g.connected()) return msGone();
        if (item.kind !== 'file') return send(res, 400, { error: 'Pick a file, not a folder' });
        return send(res, 200, { link: addLink(username, key, { kind: 'onedrive', itemId: item.id, name: item.name, webUrl: item.webUrl, via: 'picked' }) });
      }
      let u;
      try { u = new URL(String(b.url || '').trim()); } catch { return send(res, 400, { error: 'Paste a full link that starts with https://' }); }
      if (u.protocol !== 'https:' || u.username || u.password || u.href.length > 2000) return send(res, 400, { error: 'Paste a full link that starts with https://' });
      const lookup = g && /sharepoint\.com$|onedrive\.live\.com$|1drv\.ms$|\.invalid$/.test(u.hostname);
      const item = lookup ? await g.fromShareUrl(u.href) : null;
      const name = safeName(b.name, 120) !== 'Untitled' ? safeName(b.name, 120) : (item?.name || nameForUrl(u));
      if (!active() || (lookup && !g.connected())) return msGone(); // a link that never asked Microsoft is unaffected
      return send(res, 200, { link: addLink(username, key, item
        ? { kind: 'onedrive', itemId: item.id, name, webUrl: item.webUrl || u.href, via: 'pasted' }
        : { kind: 'url', name, webUrl: u.href, via: 'pasted' }) });
    } catch (e) {
      if (e.status === 400) return send(res, 400, { error: e.message });
      return msFail(e, g);
    }
  }
  if (route === 'DELETE /api/me/links') {
    const b = fields(await readJson(req), { sectionId: F.section, assignmentId: F.assignment, linkId: [rules.text(40, { pattern: /^[0-9a-f]+$/ }), true] });
    if (!active()) return signedOut();
    const key = assignmentRef(b);
    if (!key || typeof b.linkId !== 'string') return send(res, 400, { error: 'Bad link' });
    return send(res, 200, { removed: removeLink(username, key, b.linkId) });
  }

  // Disconnect only this site's account. Never delete or revoke provider data.
  if (route === 'DELETE /api/me') {
    const body = fields(await readJson(req), { password: [rules.text(200), false], confirm: [rules.text(20), false] });
    if (!active()) return signedOut();
    if (limited(username + ':delete', 5)) return send(res,429,{error:'Try again later'});
    if (viaSchoology) {
      if (body.confirm !== 'DELETE') return send(res,400,{error:'Type DELETE to confirm'});
    } else {
      if (typeof body.password !== 'string') return send(res,400,{error:'Password required'});
      if (!checkPassword(body.password, record.pw)) return send(res,403,{error:'Wrong password'});
    }

    // Synchronous cleanup after the last session check. Other devices and
    // pending provider callbacks must not repopulate deleted local state.
    // Backups go first: if one can't be cleaned, nothing is deleted and the student can retry.
    scrubBackups(username);
    workspace().erase(owner);
    clearMaterials(owner);
    removeAllLinks(username);
    endAllSessions(username);
    dropMs((m) => m.username === username);
    verified.delete(username);
    invalidate(username);
    if (!viaSchoology) {
      removeKeys(username);
      deleteUser(username);
      clearFails(username);
    }
    flushDeleted();
    return send(res, 200, { deleted: username });
  }

  return send(res, 404, { error: 'Not found' });
}

function inside(root, file) {
  const relative = path.relative(root, file);
  return !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep);
}

async function serveStatic(req, res, url) {
  const requested = path.join(PUBLIC, decodeURIComponent(url.pathname));
  if (!inside(PUBLIC, requested) || requested.includes('\0')) return send(res,403,{error:'Forbidden'});
  try {
    const root = await fs.promises.realpath(PUBLIC);
    let file = await fs.promises.realpath(requested);
    if (!inside(root,file)) return send(res,403,{error:'Forbidden'});
    if ((await fs.promises.stat(file)).isDirectory()) file = await fs.promises.realpath(path.join(file,'main.html'));
    if (!inside(root,file)) return send(res,403,{error:'Forbidden'});
    if (path.relative(root, file).split(path.sep).some((part) => part.startsWith('.'))) return send(res, 404, { error: 'Not found' });
    const buf = await fs.promises.readFile(file);
    const html = path.extname(file) === '.html';
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control':'no-cache',
      ...securityHeaders(req, { html, legacyInline: html && path.relative(root, file) !== 'main.html' }) });
    res.end(buf);
  } catch {
    send(res,404,{error:'Not found'});
  }
}

export async function handle(req, res) {
  try {
    checkRequestLine(req);
    let url;
    try { url = new URL(req.url, 'http://localhost'); }
    catch { return send(res,400,{error:'Invalid URL'}); }
    if (!url.pathname.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Method not allowed' });
      return await serveStatic(req, res, url);
    }
    if (url.searchParams.size > 20 || limited('ip:' + clientIp(req), 600)) return send(res, 429, { error: 'Too many requests. Slow down a little.' });
    cors(req, res);
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      return res.end();
    }
    await api(req, res, url);
  } catch (e) {
    if (e instanceof InputError) return send(res, e.status, { error: e.message });
    if (e instanceof WorkspaceError) return send(res, e.status, { code:e.message, error:'Workspace change rejected' });
    const badInput = e instanceof URIError;
    const status = badInput ? 400 : e instanceof SchoologyError
      ? ([401,403].includes(e.status) ? 502 : e.status)
      : e.name === 'TimeoutError' ? 504 : 500;
    const safeStatus = status >= 400 && status < 600 ? status : 502;
    if (safeStatus >= 500) console.error('Request failed', safeStatus);
    send(res, safeStatus, {error: badInput ? 'Invalid encoding' :
      e instanceof SchoologyError ? e.message : 'Request failed'});
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = http.createServer({ maxHeaderSize: 16 * 1024 }, handle);
  server.requestTimeout = 180_000;   // whole request (25 MB uploads on slow phones)
  server.headersTimeout = 20_000;    // slow-header attacks
  server.keepAliveTimeout = 5_000;
  server.maxHeadersCount = 60;
  server.maxRequestsPerSocket = 200;
  // Malformed HTTP: answer 400 and drop the connection instead of crashing.
  server.on('clientError', (err, socket) => {
    if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    else socket.destroy();
  });
  // Log unexpected errors without details from requests; a crash restarts the container.
  process.on('unhandledRejection', (e) => console.error('Unhandled rejection:', e?.name || 'Error', e?.message?.slice(0, 200)));
  process.on('uncaughtException', (e) => { console.error('Uncaught exception:', e?.name, e?.message?.slice(0, 200)); process.exit(1); });
  server.listen(PORT, HOST, () => {
    console.log('Student Academic Platform listening on port',PORT);
    startPublicCalendars();
  });
}
