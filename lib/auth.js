// Passwords (scrypt hashes) and login sessions.
// Sessions are random tokens; only their SHA-256 is saved, in data/sessions.json.
import crypto from 'node:crypto';
import { readRecords, writeRecords } from './records.js';
import path from 'node:path';
import { sealForSession, openForSession } from './vault.js';

const FILE = path.resolve('data', 'sessions.json');
// A device is signed out after 60 days without a visit; every visit renews it (team decision).
const IDLE = 60 * 86400_000;
const OLD_IDLE = 365 * 86400_000; // the rule before 2026-12-18
const LIFETIME = IDLE;
const RENEW_EVERY = 86400_000; // write the renewal at most once a day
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

// Sessions saved under the old one-year rule end 60 days after their last visit too.
function load() {
  const all = readRecords(FILE);
  const newest = Date.now() + IDLE + RENEW_EVERY; // no session made under this rule ends later (a day of clock drift allowed)
  let changed = false;
  for (const s of Object.values(all)) {
    if (!(s?.exp > newest)) continue;
    s.exp = s.until = s.exp - OLD_IDLE + IDLE;
    changed = true;
  }
  if (changed) writeRecords(FILE, all);
  return all;
}
const bearer = req => /^Bearer (\S+)$/.exec(req.headers.authorization || '')?.[1];

function validSession(s, now) {
  return typeof s?.username === 'string' && s.username && s.creds &&
    Number.isFinite(s.exp) && s.exp > now && Number.isFinite(s.until) && s.until > now;
}

// Microsoft redirects return without the site's bearer token. Check the
// originating session hash retained by the server before issuing a handoff.
export function sessionActive(id, username) {
  const session = load()[id];
  return validSession(session, Date.now()) && session.username === username;
}

function save(all) {
  const now = Date.now();
  for (const [k, v] of Object.entries(all)) if (!validSession(v, now)) delete all[k];
  writeRecords(FILE, all);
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
  const token = bearer(req);
  if (!token) return null;
  const all = load();
  const s = all[sha(token)];
  const now = Date.now();
  if (!validSession(s, now)) return null;
  const creds = openForSession(token, s.creds);
  if (!creds) return null;
  // Each visit pushes both limits 60 days ahead (saved at most once a day).
  if (s.exp - now <= IDLE - RENEW_EVERY) {
    s.exp = s.until = now + IDLE;
    save(all);
  }
  return { username: s.username, creds };
}

export function endSession(req) {
  const token = bearer(req);
  if (!token) return;
  const all = load();
  const key = sha(token);
  const closing = all[key];
  if (!closing) return;
  delete all[key];
  save(all);
  return closing.username;
}

export function endAllSessions(username) {
  const all = load();
  for (const [k, v] of Object.entries(all)) if (v?.username === username) delete all[k];
  save(all);
}

// Extra secrets for one session (e.g. the Microsoft sign-in), sealed with the session token like
// the Schoology creds: only the browser holding the token can unlock them. value null removes it.
const EXTRA_FIELDS = new Set(['ms']);
export function sessionSecret(req, field) {
  const token = bearer(req);
  if (!token || !EXTRA_FIELDS.has(field)) return null;
  const s = load()[sha(token)];
  if (!validSession(s, Date.now()) || !s[field]) return null;
  return openForSession(token, s[field]);
}
/** onlyIf(current): save only if the stored secret is still the one the caller worked from. */
export function setSessionSecret(req, field, value, onlyIf = null) {
  const token = bearer(req);
  if (!token || !EXTRA_FIELDS.has(field)) return false;
  const all = load();
  const s = all[sha(token)];
  if (!validSession(s, Date.now())) return false;
  if (onlyIf && !onlyIf(s[field] ? openForSession(token, s[field]) : null)) return false;
  if (value == null) delete s[field]; else s[field] = sealForSession(token, value);
  save(all);
  return true;
}
/** Hash of this request's session token (to match a sign-in that started in this session). */
export const sessionId = (req) => { const t = bearer(req); return t ? sha(t) : null; };
