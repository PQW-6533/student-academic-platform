// The site's own data in one SQLite file, data/app.sqlite (owner-only):
//   records  - accounts, sessions and document links (one row per entry, JSON value)
//   keyfiles - each student's encrypted Schoology key box (see vault.js)
// Personal coursework stays in data/workspace.sqlite (lib/workspace.js).
// Older versions kept JSON files; they are imported the first time they're needed and then
// renamed to <name>.migrated as a backup.
import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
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
  const { user_version: version } = db.prepare('PRAGMA user_version').get();
  if (version > 1) { db.close(); throw new Error('data/app.sqlite was made by a newer version'); }
  db.exec(`
    PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000; PRAGMA secure_delete=ON;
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
    PRAGMA user_version=1;
  `);
  finishMigrations(db);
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

// Windows can't sync a folder; everywhere else this makes a rename survive a power cut.
function syncDir(file) {
  try { const fd = fs.openSync(path.dirname(file)); try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); } } catch {}
}
/** Replace a file in one step: a crash leaves the old contents or the new, never half. */
function replaceFile(file, text) {
  const tmp = `${file}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, text, { mode: 0o600, flag: 'wx', flush: true });
  fs.renameSync(tmp, file);
  syncDir(file);
}
const checkpoint = (db) => db.exec('PRAGMA wal_checkpoint(TRUNCATE)');

/**
 * Import an old file once: importer(db) and the marker are one transaction, then the file becomes a
 * backup. The marker decides: with it the file is never read again, so deleted data can't come back.
 * If we stop in between, finishMigrations completes the rename at the next start.
 */
export function migrateOnce(file, importer) {
  const db = appDb();
  const source = path.relative(path.resolve('data'), file).split(path.sep).join('/');
  if (db.prepare('SELECT 1 FROM migrated WHERE source = ?').get(source)) return;
  if (!fs.existsSync(file)) return;
  tx((d) => {
    importer(d);
    d.prepare('INSERT OR REPLACE INTO migrated (source, at) VALUES (?, ?)').run(source, new Date().toISOString());
  });
  try { // the commit above is on disk (synchronous=FULL), so the original may go even if the power fails
    fs.renameSync(file, file + '.migrated');
    syncDir(file);
  } catch { console.error('An imported file could not be renamed yet; trying again at the next start'); }
}

// Files that were imported but not renamed (stopped in between). Their data may have been deleted from
// the database since, so only entries that still exist are kept as a backup. A file that appears next
// to its backup was put there later (an older version, a restore): leave it for a person to look at.
// Account deletion cleans both.
function finishMigrations(db) {
  for (const { source } of db.prepare('SELECT source FROM migrated').all()) {
    const file = path.resolve('data', source);
    if (!fs.existsSync(file)) continue;
    if (fs.existsSync(file + '.migrated')) { console.error('An old data file was found next to its imported backup; ignoring it'); continue; }
    try {
      checkpoint(db);
      let keep;
      if (source.startsWith('keys/')) {
        const has = db.prepare('SELECT 1 FROM keyfiles WHERE username = ?').get(source.slice('keys/'.length, -'.enc'.length));
        keep = has ? fs.readFileSync(file, 'utf8') : null;
      } else {
        const has = db.prepare('SELECT 1 FROM records WHERE collection = ? AND id = ?');
        const rows = Object.entries(JSON.parse(fs.readFileSync(file, 'utf8'))).filter(([id]) => has.get(source, id));
        keep = rows.length ? JSON.stringify(Object.fromEntries(rows)) : null;
      }
      if (keep === null) fs.rmSync(file);
      else { replaceFile(file, keep); fs.renameSync(file, file + '.migrated'); }
      syncDir(file);
    } catch { console.error('An imported file could not be cleaned up; trying again at the next start'); }
  }
}

/** Delete one student's own old file, its backup and any half-written copy. */
export function removeOldFile(file) {
  const dir = path.dirname(file), name = path.basename(file);
  if (!fs.existsSync(dir)) return;
  for (const f of fs.readdirSync(dir)) {
    if (f.startsWith(name) && /^(\.migrated)?(\.([0-9a-f]+\.)?tmp)?$/.test(f.slice(name.length))) fs.rmSync(path.join(dir, f), { force: true });
  }
  syncDir(file);
}
/** Run fn and forget that this file was imported: it no longer exists, and its name can identify a student. */
export function removeImported(file, fn) {
  removeOldFile(file); // first: without its file, the data can't be imported again
  const source = path.relative(path.resolve('data'), path.resolve(file)).split(path.sep).join('/');
  tx((db) => { fn(db); db.prepare('DELETE FROM migrated WHERE source = ?').run(source); });
}

/**
 * Remove one student from the shared old files: the originals (if renaming was interrupted), their
 * *.migrated backups and half-written copies. removeAllLinks and removeKeys clear the per-student ones.
 * Throws if a file can't be cleaned, so a deletion never claims more than it did.
 */
export function scrubBackups(username) {
  appDb();
  const dir = path.resolve('data');
  for (const f of fs.readdirSync(dir)) if (/^(users|sessions)\.json(\.migrated)?(\.[0-9a-f]+)?\.tmp$/.test(f)) fs.rmSync(path.join(dir, f), { force: true });
  const drop = (name, gone) => {
    for (const file of [path.join(dir, name), path.join(dir, name + '.migrated')]) {
      if (!fs.existsSync(file)) continue;
      const all = Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')));
      const keep = all.filter(([id, value]) => !gone(id, value));
      if (keep.length !== all.length) replaceFile(file, JSON.stringify(Object.fromEntries(keep)));
    }
  };
  drop('users.json', (id) => id === username);
  drop('sessions.json', (id, value) => value?.username === username);
}

/** Deleted rows are zeroed in the database; also empty the write-ahead log that still holds them. */
export const flushDeleted = () => appDb().exec('PRAGMA wal_checkpoint(TRUNCATE)');
