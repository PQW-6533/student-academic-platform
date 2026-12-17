// Student Academic Platform: zero-dependency Node server.
//   POST   /api/users       {username, key, secret, password}  connect Schoology + set password -> {token}
//   POST   /api/login       {username, password}               -> {token}
//   POST   /api/logout      (Bearer token)
//   GET    /api/me/summary  (Bearer token)  courses, assignments, grades from Schoology
//   DELETE /api/me          {password} (Bearer token)  forget the account and its Schoology key
// Everything else is served from ./docs (main.html is the page).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { Schoology, SchoologyError } from './lib/schoology.js';
import { getUser, putUser, deleteUser, normalize, validUsername } from './lib/store.js';
import { lockKeys, unlockKeys, removeKeys } from './lib/vault.js';
import { MIN_PASSWORD, hashPassword, checkPassword, lockedFor, noteFail, clearFails, newSession, sessionUser, endSession, endAllSessions } from './lib/auth.js';

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const PUBLIC = path.resolve('docs'); // also the GitHub Pages folder
const CACHE_MS = 60_000;
const cache = new Map(); // username -> { at, data }
// Pages hosted elsewhere (GitHub Pages) may call this API from the browser.
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || 'https://pqw-6533.github.io').split(',').map((o) => o.trim()).filter(Boolean);

function cors(req, res) {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    // Chrome's Private Network Access: lets a public https page reach a server on 127.0.0.1 / LAN.
    if (req.headers['access-control-request-private-network']) res.setHeader('Access-Control-Allow-Private-Network', 'true');
  }
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 10_000) throw new SchoologyError(413, 'Request too large');
  }
  try {
    return JSON.parse(raw || '{}');
  } catch {
    throw new SchoologyError(400, 'Body must be JSON');
  }
}

async function buildSummary(record) {
  const s = new Schoology(record.key, record.secret);
  const me = await s.me();
  const uid = me.uid || me.id;
  const [sections, gradeSections] = await Promise.all([s.sections(uid), s.grades(uid).catch(() => [])]);

  // assignment_id -> grade info, section_id -> final grade
  const grades = new Map();
  const finals = new Map();
  for (const gs of gradeSections) {
    for (const p of gs.period || []) for (const a of p.assignment || []) grades.set(String(a.assignment_id), a);
    const fg = (gs.final_grade || []).filter((f) => f.grade !== null && f.grade !== '');
    if (fg.length) finals.set(String(gs.section_id), fg[fg.length - 1].grade);
  }

  const perSection = await Promise.allSettled(sections.map((sec) => s.assignments(sec.id)));
  const courses = [];
  const assignments = [];
  sections.forEach((sec, i) => {
    const course = [sec.course_title, sec.section_title].filter(Boolean).join(' · ');
    const r = perSection[i];
    courses.push({ id: sec.id, title: course, grade: finals.get(String(sec.id)) ?? null, error: r.status === 'rejected' ? r.reason.message : null });
    if (r.status !== 'fulfilled') return;
    for (const a of r.value) {
      const g = grades.get(String(a.id));
      assignments.push({
        id: a.id,
        title: a.title,
        course,
        due: a.due || null, // "YYYY-MM-DD HH:MM:SS", school local time
        url: a.web_url || null,
        maxPoints: a.max_points != null ? Number(a.max_points) : null,
        grade: g && g.grade !== null && g.grade !== '' ? g.grade : null,
      });
    }
  });

  return {
    user: { name: me.name_display || [me.name_first, me.name_last].filter(Boolean).join(' '), uid, picture: me.picture_url || null },
    courses,
    assignments,
    fetchedAt: new Date().toISOString(),
  };
}

async function api(req, res, url) {
  const route = `${req.method} ${url.pathname.replace(/\/+$/, '')}`;

  // Connect (or reconnect) a Schoology key and set the account password.
  if (route === 'POST /api/users') {
    const { username: rawName, key, secret, password } = await readJson(req);
    const username = normalize(rawName);
    if (!validUsername(username)) return send(res, 400, { error: 'Username: 2-40 letters, numbers, . _ -' });
    if (!key || !secret) return send(res, 400, { error: 'Consumer key and secret are both required' });
    if (typeof password !== 'string' || password.length < MIN_PASSWORD) return send(res, 400, { error: `Password must be at least ${MIN_PASSWORD} characters` });
    const creds = { key: key.trim(), secret: secret.trim() };
    let me;
    try {
      me = await new Schoology(creds.key, creds.secret).me();
    } catch (e) {
      return send(res, 400, { error: 'Schoology did not accept that key and secret', detail: e.message });
    }
    const uid = String(me.uid || me.id);
    // The username stays with the Schoology account that made it: reconnecting
    // (e.g. forgot password) only works with a key for that same Schoology user.
    const existing = getUser(username);
    if (existing && existing.uid != null && String(existing.uid) !== uid) return send(res, 409, { error: 'That username belongs to a different Schoology account' });
    lockKeys(username, password, creds);
    putUser(username, { uid, name: me.name_display, pw: hashPassword(password), savedAt: new Date().toISOString() });
    endAllSessions(username); // a reconnect / password change signs out other devices
    clearFails(username);
    cache.delete(username);
    return send(res, 201, { username, name: me.name_display, token: newSession(username, creds) });
  }

  if (route === 'POST /api/login') {
    const { username: rawName, password } = await readJson(req);
    const username = normalize(rawName);
    const wait = lockedFor(username);
    if (wait) return send(res, 429, { error: `Too many wrong passwords. Try again in ${Math.ceil(wait / 60)} min.` });
    const record = getUser(username);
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
      lockKeys(username, password, creds);
      const { key, secret, ...rest } = record;
      putUser(username, rest);
    } else {
      creds = unlockKeys(username, password);
    }
    if (!creds) return send(res, 409, { error: 'Your saved Schoology key is missing. Connect again below with your key to restore it.', code: 'no_keys' });
    return send(res, 200, { username, name: record.name, token: newSession(username, creds) });
  }

  if (route === 'POST /api/logout') {
    endSession(req);
    return send(res, 200, { ok: true });
  }

  // Everything below needs a signed-in user.
  const session = sessionUser(req);
  const username = session?.username;
  const record = username && getUser(username);
  if (!record) return send(res, 401, { error: 'Please sign in again', code: 'signed_out' });

  if (route === 'GET /api/me/summary') {
    const hit = cache.get(username);
    if (hit && Date.now() - hit.at < CACHE_MS && !url.searchParams.has('refresh')) return send(res, 200, hit.data);
    const data = await buildSummary(session.creds);
    cache.set(username, { at: Date.now(), data });
    return send(res, 200, data);
  }

  // Disconnect: forget the Schoology key and the account. Needs the password again.
  if (route === 'DELETE /api/me') {
    const { password } = await readJson(req);
    if (!checkPassword(password, record.pw)) return send(res, 403, { error: 'Wrong password' });
    deleteUser(username);
    removeKeys(username);
    endAllSessions(username);
    cache.delete(username);
    return send(res, 200, { deleted: username });
  }

  return send(res, 404, { error: 'Not found' });
}

function serveStatic(req, res, url) {
  let file = path.join(PUBLIC, decodeURIComponent(url.pathname));
  if (!file.startsWith(PUBLIC)) return send(res, 403, { error: 'Forbidden' });
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'main.html');
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, { error: 'Not found' });
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(buf);
  });
}

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (url.pathname.startsWith('/api/')) {
        cors(req, res);
        if (req.method === 'OPTIONS') {
          res.writeHead(204);
          return res.end();
        }
        await api(req, res, url);
      }
      else serveStatic(req, res, url);
    } catch (e) {
      const status = e instanceof SchoologyError ? (e.status === 401 || e.status === 403 ? 502 : e.status) : 500;
      console.error(e);
      send(res, status >= 400 && status < 600 ? status : 500, { error: e.message });
    }
  })
  .listen(PORT, HOST, () => console.log(`Student Academic Platform on http://${HOST}:${PORT}`));
