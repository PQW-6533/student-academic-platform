// Student Academic Platform: zero-dependency Node server.
//   GET    /api/oauth/start?return=URL  "Sign in with Schoology" -> Schoology -> /api/oauth/callback -> URL#sap_token=...
//   POST   /api/users       {username, key, secret, password}  connect Schoology + set password -> {token}
//   POST   /api/login       {username, password}               -> {token}
//   POST   /api/logout      (Bearer token)
//   GET    /api/me/summary  (Bearer token)  courses, assignments, grades from Schoology
//   POST   /api/me/upload   raw file, X-Filename header  -> {id}   (Schoology temporary file)
//   POST   /api/me/submit   {sectionId, assignmentId, fileIds | text}  turn in homework
//   DELETE /api/me          {password} (Bearer token)  forget the account and its Schoology key
// Everything else is served from ./docs (main.html is the page).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { Schoology, SchoologyError, requestToken, authorizeUrl, accessToken } from './lib/schoology.js';
import { getUser, putUser, deleteUser, normalize, validUsername } from './lib/store.js';
import { lockKeys, unlockKeys, removeKeys } from './lib/vault.js';
import { MIN_PASSWORD, hashPassword, checkPassword, lockedFor, noteFail, clearFails, newSession, sessionUser, endSession, endAllSessions } from './lib/auth.js';

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const PUBLIC = path.resolve('docs'); // also the GitHub Pages folder
const CACHE_MS = 60_000;
const cache = new Map(); // username -> { at, data }

// "Sign in with Schoology": the site's own Schoology API key acts as the app key.
// Keep it in the server's environment (.env), never in the repo.
const APP_KEY = process.env.SCHOOLOGY_APP_KEY || '';
const APP_SECRET = process.env.SCHOOLOGY_APP_SECRET || '';
const SCHOOLOGY_DOMAIN = process.env.SCHOOLOGY_DOMAIN || 'troyschools.schoology.com';
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/$/, ''); // e.g. https://zimaos-1.tail78c82d.ts.net
const pendingLogins = new Map(); // request token -> { tokenSecret, returnTo, exp }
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
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readJson(req, max = 10_000) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > max) throw new SchoologyError(413, 'Request too large');
  }
  try {
    return JSON.parse(raw || '{}');
  } catch {
    throw new SchoologyError(400, 'Body must be JSON');
  }
}

function clientFor(creds) {
  return creds.token ? new Schoology(APP_KEY, APP_SECRET, creds.token, creds.tokenSecret) : new Schoology(creds.key, creds.secret);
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
    if (size > max) throw new SchoologyError(413, `File is too big (max ${max / 1024 / 1024} MB)`);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function buildSummary(creds) {
  const s = clientFor(creds);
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
  const titles = new Map(); // assignment id -> { title, url }
  sections.forEach((sec, i) => {
    const course = [sec.course_title, sec.section_title].filter(Boolean).join(' · ');
    const r = perSection[i];
    courses.push({ id: sec.id, title: course, grade: finals.get(String(sec.id)) ?? null, error: r.status === 'rejected' ? r.reason.message : null, current: true });
    if (r.status !== 'fulfilled') return;
    for (const a of r.value) {
      titles.set(String(a.id), { title: a.title, url: a.web_url || null });
      const g = grades.get(String(a.id));
      assignments.push({
        id: a.id,
        sectionId: sec.id,
        title: a.title,
        course,
        // students can turn work in when the assignment has a dropbox that isn't locked
        canSubmit: String(a.allow_dropbox) === '1' && !Number(a.dropbox_locked || 0),
        due: a.due || null, // "YYYY-MM-DD HH:MM:SS", school local time
        url: a.web_url || null,
        maxPoints: a.max_points != null ? Number(a.max_points) : null,
        grade: g && g.grade !== null && g.grade !== '' ? g.grade : null,
        status: (g && ({ 1: 'Excused', 2: 'Incomplete', 3: 'Missing' })[g.exception]) || null,
        type: a.type || 'assignment',
        description: String(a.description || '').slice(0, 2000),
      });
    }
  });

  // Courses that only appear in the gradebook (e.g. last semester): look up their names.
  const known = new Set(courses.map((c) => String(c.id)));
  const extra = gradeSections.filter((gs) => !known.has(String(gs.section_id)));
  const extraInfo = await Promise.allSettled(extra.map((gs) => s.get(`/sections/${gs.section_id}`)));
  extra.forEach((gs, i) => {
    const info = extraInfo[i].status === 'fulfilled' ? extraInfo[i].value : {};
    const title = [info.course_title, info.section_title].filter(Boolean).join(' · ') || `Course ${gs.section_id}`;
    courses.push({ id: gs.section_id, title, grade: finals.get(String(gs.section_id)) ?? null, error: null, current: false });
  });

  // Grades kept under an older section of the same course (e.g. after a schedule change)
  // belong to the current course of that name, so show them there.
  const courseName = (t) => t.split(' · ')[0].trim().toLowerCase();
  for (const old of courses.filter((c) => !c.current)) {
    const cur = courses.find((c) => c.current && !c.mergedFrom && courseName(c.title) === courseName(old.title) && !gradeSections.some((g) => String(g.section_id) === String(c.id)));
    if (!cur) continue;
    cur.mergedFrom = old.id;
    if (cur.grade == null) cur.grade = old.grade;
    old.mergedInto = cur.id;
  }

  // Full gradebook per course: grading periods, category averages, every graded item.
  const STATUS = { 1: 'Excused', 2: 'Incomplete', 3: 'Missing' };
  const TYPE = { assignment: 'Assignment', discussion: 'Discussion', assessment: 'Test/Quiz', assessment_v2: 'Test/Quiz', document: 'Document' };
  const empty = (v) => v === null || v === undefined || v === '';
  for (const c of courses) {
    const gs = gradeSections.find((x) => String(x.section_id) === String(c.mergedFrom ?? c.id));
    if (!gs) {
      c.gradebook = null;
      continue;
    }
    const cats = new Map((gs.grading_category || []).map((g) => [String(g.id), g.title]));
    const finalsBy = new Map((gs.final_grade || []).map((f) => [String(f.period_id), f]));
    c.gradebook = (gs.period || []).map((p) => {
      const f = finalsBy.get(String(p.period_id));
      return {
        title: p.period_title || 'Grading period',
        grade: f && !empty(f.grade) ? f.grade : null,
        categories: ((f && f.grading_category) || [])
          .filter((g) => !empty(g.grade))
          .map((g) => ({ title: cats.get(String(g.category_id)) || 'Category', grade: g.grade })),
        items: (p.assignment || [])
          .map((a) => {
            const t = titles.get(String(a.assignment_id));
            return {
              title: t?.title || `${TYPE[a.type] || 'Item'} (title hidden by Schoology)`,
              url: t?.url || null,
              grade: empty(a.grade) ? null : a.grade,
              max: empty(a.max_points) ? null : Number(a.max_points),
              status: STATUS[a.exception] || (a.pending ? 'Pending' : null),
              category: cats.get(String(a.category_id)) || null,
              comment: a.comment || null,
              when: a.timestamp ? a.timestamp * 1000 : null,
            };
          })
          .sort((x, y) => (y.when || 0) - (x.when || 0)),
      };
    });
  }
  for (let i = courses.length - 1; i >= 0; i--) if (courses[i].mergedInto) courses.splice(i, 1);
  // newest grading period first (titles like "Quarter 2: 11/..."), catch-all "other" last
  for (const c of courses) c.gradebook?.sort((a, b) => (a.title === 'other') - (b.title === 'other') || b.title.localeCompare(a.title, undefined, { numeric: true }));

  return {
    user: { name: me.name_display || [me.name_first, me.name_last].filter(Boolean).join(' '), uid, picture: me.picture_url || null },
    courses,
    assignments,
    fetchedAt: new Date().toISOString(),
  };
}

async function api(req, res, url) {
  const route = `${req.method} ${url.pathname.replace(/\/+$/, '')}`;

  if (route === 'GET /api/config') {
    return send(res, 200, { schoologySignIn: Boolean(APP_KEY && APP_SECRET), schoologyDomain: SCHOOLOGY_DOMAIN });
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
  const viaSchoology = Boolean(session?.creds?.token); // signed in with Schoology: no saved account
  const record = username && (viaSchoology ? { schoology: true } : getUser(username));
  if (!record) return send(res, 401, { error: 'Please sign in again', code: 'signed_out' });

  if (route === 'GET /api/me/summary') {
    const hit = cache.get(username);
    if (hit && Date.now() - hit.at < CACHE_MS && !url.searchParams.has('refresh')) return send(res, 200, hit.data);
    const data = await buildSummary(session.creds);
    cache.set(username, { at: Date.now(), data });
    return send(res, 200, data);
  }

  // Homework, step 1: upload one file (raw body; name in X-Filename) to Schoology's temporary storage.
  if (route === 'POST /api/me/upload') {
    const name = decodeURIComponent(String(req.headers['x-filename'] || 'file')).replace(/[\\/\r\n]/g, '_').slice(0, 200);
    const bytes = await readBytes(req, MAX_UPLOAD);
    if (!bytes.length) return send(res, 400, { error: 'The file is empty' });
    const id = await clientFor(session.creds).uploadFile(name, bytes, req.headers['content-type']);
    return send(res, 200, { id, name });
  }

  // Homework, step 2: turn in the uploaded files, or typed text, for one assignment.
  if (route === 'POST /api/me/submit') {
    const { sectionId, assignmentId, fileIds, text } = await readJson(req, 300_000);
    if (!/^\d+$/.test(String(sectionId)) || !/^\d+$/.test(String(assignmentId))) return send(res, 400, { error: 'Missing assignment' });
    const sgy = clientFor(session.creds);
    let r;
    if (Array.isArray(fileIds) && fileIds.length) {
      if (!fileIds.every((f) => /^\d+$/.test(String(f)))) return send(res, 400, { error: 'Bad file id' });
      r = await sgy.submitFiles(sectionId, assignmentId, fileIds);
    } else if (typeof text === 'string' && text.trim()) {
      r = await sgy.submitText(sectionId, assignmentId, text);
    } else {
      return send(res, 400, { error: 'Add a file or type your answer first' });
    }
    cache.delete(username);
    const rev = (r.revision || [])[0] || {};
    return send(res, 200, { ok: true, revisionId: rev.revision_id ?? null, late: Boolean(Number(rev.late || 0)) });
  }

  // Disconnect: forget the Schoology key and the account. Needs the password again.
  if (route === 'DELETE /api/me') {
    if (viaSchoology) return send(res, 400, { error: 'Signed in with Schoology: nothing is saved here. Tap Sign out to end the session.' });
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
