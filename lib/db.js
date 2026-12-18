// The site's own data in one SQLite file, data/app.sqlite (owner-only):
//   records  - accounts, sessions and document links (one row per entry, JSON value)
//   keyfiles - each student's encrypted Schoology key box (see vault.js)
// Personal coursework stays in data/workspace.sqlite (lib/workspace.js).
// Older versions kept JSON files; they are imported the first time they're needed and then
// renamed to <name>.migrated as a backup.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const open = new Map(); // absolute path -> DatabaseSync

export function appDb() {
  const file = path.resolve('data', 'app.sqlite');
  let db = open.get(file);
  if (db) return db;
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  if (!fs.existsSync(file)) fs.closeSync(fs.openSync(file, 'wx', 0o600)); // owner-only before SQLite opens it
  db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=5000; PRAGMA secure_delete=ON;
    CREATE TABLE IF NOT EXISTS records (
      collection TEXT NOT NULL, id TEXT NOT NULL,
      value TEXT NOT NULL CHECK (json_valid(value)),
      PRIMARY KEY (collection, id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS keyfiles (
      username TEXT PRIMARY KEY,
      box TEXT NOT NULL CHECK (json_valid(box))
    ) STRICT;
    CREATE TABLE IF NOT EXISTS migrated (source TEXT PRIMARY KEY, at TEXT NOT NULL) STRICT;
  `);
  open.set(file, db);
  return db;
}

/** Run fn inside one write transaction (all or nothing). */
export function tx(fn) {
  const db = appDb();
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn(db);
    db.exec('COMMIT');
    return out;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

/** Import an old file once: importer(db) runs in a transaction, then the file is renamed. */
export function migrateOnce(file, importer) {
  const db = appDb();
  const source = path.relative(path.resolve('data'), file);
  if (db.prepare('SELECT 1 FROM migrated WHERE source = ?').get(source)) return;
  if (!fs.existsSync(file)) return;
  tx((d) => {
    importer(d);
    d.prepare('INSERT OR REPLACE INTO migrated (source, at) VALUES (?, ?)').run(source, new Date().toISOString());
  });
  fs.renameSync(file, file + '.migrated');
}
