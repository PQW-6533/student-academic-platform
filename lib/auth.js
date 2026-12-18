// Passwords (scrypt hashes) and login sessions.
// Sessions are random tokens; only their SHA-256 is saved, in data/sessions.json.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { sealForSession, openForSession } from './vault.js';

const FILE = path.resolve('data', 'sessions.json');
const IDLE = 12 * 3600_000;
const LIFETIME = 7 * 86400_000;
const MAX_FAILS = 5;
const LOCK_MS = 5 * 60_000;

export const MIN_PASSWORD = 8;

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

export function checkPassword(password, pw) {
  if (!pw?.salt || !pw?.hash) return false;
  const got = crypto.scryptSync(String(password), pw.salt, 64);
  const want = Buffer.from(pw.hash, 'hex');
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

// --- failed-login lockout (in memory) ---
const fails = new Map(); // username -> { count, until }

export function lockedFor(username) {
  const f = fails.get(username);
  return f && f.until > Date.now() ? Math.ceil((f.until - Date.now()) / 1000) : 0;
}

export function noteFail(username) {
  const f = fails.get(username) || { count: 0, until: 0 };
  f.count += 1;
  if (f.count >= MAX_FAILS) {
    f.until = Date.now() + LOCK_MS;
    f.count = 0;
  }
  fails.set(username, f);
}

export const clearFails = (username) => fails.delete(username);

// --- sessions ---
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

function load() {
  try {
    const records = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (!records || typeof records !== 'object' || Array.isArray(records)) throw new Error('Invalid store');
    return Object.assign(Object.create(null), records);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
    return Object.create(null);
  }
}

function save(all) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true, mode: 0o700 });
  const now = Date.now();
  for (const [k, v] of Object.entries(all)) if (!v.until || v.exp <= now || v.until <= now) delete all[k];
  fs.writeFileSync(FILE + '.tmp', JSON.stringify(all, null, 2), { mode: 0o600 });
  fs.renameSync(FILE + '.tmp', FILE);
}

/** Start a session; the user's Schoology creds are kept sealed with the token itself. */
export function newSession(username, creds) {
  const token = crypto.randomBytes(32).toString('base64url');
  const all = load();
  all[sha(token)] = { username, exp: Date.now() + IDLE, until: Date.now() + LIFETIME, creds: sealForSession(token, creds) };
  save(all);
  return token;
}

/** -> { username, creds } for a valid session, else null. */
export function sessionUser(req) {
  const m = /^Bearer (\S+)$/.exec(req.headers.authorization || '');
  if (!m) return null;
  const s = load()[sha(m[1])];
  if (!s || !Number.isFinite(s.until) || s.until <= Date.now() || !Number.isFinite(s.exp) || s.exp <= Date.now() || !s.creds) return null;
  const creds = openForSession(m[1], s.creds);
  if (!creds) return null;
  // Avoid rewriting every session for each request. Never extend the hard cap.
  if (s.until > s.exp && s.exp - Date.now() < IDLE - 300_000) {
    const all = load();
    all[sha(m[1])].exp = Math.min(s.until, Date.now() + IDLE);
    save(all);
  }
  return { username: s.username, creds };
}

export function endSession(req) {
  const m = /^Bearer (\S+)$/.exec(req.headers.authorization || '');
  if (!m) return;
  const all = load();
  delete all[sha(m[1])];
  save(all);
}

export function endAllSessions(username) {
  const all = load();
  for (const [k, v] of Object.entries(all)) if (v.username === username) delete all[k];
  save(all);
}
