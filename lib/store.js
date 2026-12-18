// Account list in data/users.json (owner-only file): username -> Schoology uid, display name,
// password hash. The Schoology key + secret are NOT here: see vault.js (data/keys/<username>.enc).
import fs from 'node:fs';
import path from 'node:path';

const DIR = path.resolve('data');
const FILE = path.join(DIR, 'users.json');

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
