// Keyed record sets (accounts, sessions, document links), stored in SQLite (lib/db.js).
// A "file" names a set, e.g. data/users.json -> set "users.json"; an old JSON file of that
// name is imported the first time the set is read.
import fs from 'node:fs';
import path from 'node:path';
import { appDb, tx, migrateOnce, removeImported } from './db.js';

const setName = (file) => path.relative(path.resolve('data'), path.resolve(file)).split(path.sep).join('/');

function importJson(file) {
  migrateOnce(file, (db) => {
    const records = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!records || typeof records !== 'object' || Array.isArray(records)) throw new Error('Invalid store');
    const set = setName(file);
    const ins = db.prepare('INSERT OR REPLACE INTO records (collection, id, value) VALUES (?, ?, ?)');
    for (const [id, value] of Object.entries(records)) ins.run(set, id, JSON.stringify(value));
  });
}

/** All entries of a set as {id: value}. A missing set is empty. */
export function readRecords(file) {
  importJson(file);
  const out = Object.create(null);
  for (const row of appDb().prepare('SELECT id, value FROM records WHERE collection = ?').all(setName(file))) out[row.id] = JSON.parse(row.value);
  return out;
}

/** Replace a whole set with these entries (one transaction). */
export function writeRecords(file, records) {
  importJson(file);
  const set = setName(file);
  tx((db) => {
    db.prepare('DELETE FROM records WHERE collection = ?').run(set);
    const ins = db.prepare('INSERT INTO records (collection, id, value) VALUES (?, ?, ?)');
    for (const [id, value] of Object.entries(records)) ins.run(set, id, JSON.stringify(value));
  });
}

/** Delete a whole set, with its old file and backup. Nothing is imported first. */
export function removeRecords(file) {
  removeImported(file, (db) => db.prepare('DELETE FROM records WHERE collection = ?').run(setName(file)));
}
