// Student Academic Platform: zero-dependency Node server.
//   GET    /api/users/:username/summary   courses, assignments, grades from Schoology
//   POST   /api/users                     {username, key, secret} save a user's Schoology API key
//   DELETE /api/users/:username           {secret} forget a user's key
// Everything else is served from ./docs (main.html is the page).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { Schoology, SchoologyError } from './lib/schoology.js';
import { getUser, putUser, deleteUser, normalize, validUsername } from './lib/store.js';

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
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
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
  const parts = url.pathname.split('/').filter(Boolean); // ['api','users',...]
  if (parts[1] !== 'users') return send(res, 404, { error: 'Not found' });

  if (req.method === 'POST' && parts.length === 2) {
    const { username: rawName, key, secret } = await readJson(req);
    const username = normalize(rawName);
    if (!validUsername(username)) return send(res, 400, { error: 'Username: 2-40 letters, numbers, . _ -' });
    if (!key || !secret) return send(res, 400, { error: 'Consumer key and secret are both required' });
    const existing = getUser(username);
    if (existing && existing.key !== key.trim()) return send(res, 409, { error: 'That username is already used with a different Schoology key' });
    const record = { key: key.trim(), secret: secret.trim() };
    let me;
    try {
      me = await new Schoology(record.key, record.secret).me();
    } catch (e) {
      return send(res, 400, { error: 'Schoology did not accept that key and secret', detail: e.message });
    }
    putUser(username, { ...record, uid: me.uid || me.id, name: me.name_display, savedAt: new Date().toISOString() });
    cache.delete(username);
    return send(res, 201, { username, name: me.name_display });
  }

  const username = normalize(decodeURIComponent(parts[2] || ''));
  const record = getUser(username);

  if (req.method === 'DELETE' && parts.length === 3) {
    const { secret } = await readJson(req);
    if (!record) return send(res, 404, { error: 'No such user' });
    if (secret?.trim() !== record.secret) return send(res, 403, { error: 'Secret does not match' });
    deleteUser(username);
    cache.delete(username);
    return send(res, 200, { deleted: username });
  }

  if (req.method === 'GET' && parts[3] === 'summary') {
    if (!record) return send(res, 404, { error: 'No Schoology key saved for that username yet' });
    const hit = cache.get(username);
    if (hit && Date.now() - hit.at < CACHE_MS && !url.searchParams.has('refresh')) return send(res, 200, hit.data);
    const data = await buildSummary(record);
    cache.set(username, { at: Date.now(), data });
    return send(res, 200, data);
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
