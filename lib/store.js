// Account list in data/users.json (owner-only file): username -> Schoology uid, display name,
// password hash. The Schoology key + secret are NOT here: see vault.js (data/keys/<username>.enc).
import { readRecords, writeRecords } from './records.js';
import path from 'node:path';

const DIR = path.resolve('data');
const FILE = path.join(DIR, 'users.json');

const load = () => readRecords(FILE);

export const normalize = u => typeof u === 'string' ? u.trim().toLowerCase() : '';
export const validUsername = (u) => /^[a-z0-9._-]{2,40}$/.test(u);

export function getUser(username) {
  return load()[normalize(username)] || null;
}

export function putUser(username, record) {
  const all = load();
  all[normalize(username)] = record;
  writeRecords(FILE, all);
}

export function deleteUser(username) {
  const all = load();
  delete all[normalize(username)];
  writeRecords(FILE, all);
}
