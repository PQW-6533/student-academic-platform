// Account list in data/users.json (owner-only file): username -> Schoology uid, display name,
// password hash. The Schoology key + secret are NOT here: see vault.js (data/keys/<username>.enc).
import fs from 'node:fs';
import path from 'node:path';

const DIR = path.resolve('data');
const FILE = path.join(DIR, 'users.json');

function load() {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {
    return {};
  }
}

function save(all) {
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(all, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, FILE);
}

export const normalize = (u) => String(u || '').trim().toLowerCase();
export const validUsername = (u) => /^[a-z0-9._-]{2,40}$/.test(u);

export function getUser(username) {
  return load()[normalize(username)] || null;
}

export function putUser(username, record) {
  const all = load();
  all[normalize(username)] = record;
  save(all);
}

export function deleteUser(username) {
  const all = load();
  delete all[normalize(username)];
  save(all);
}
