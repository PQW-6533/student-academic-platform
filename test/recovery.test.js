import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('accounts, encrypted keys, sessions and links survive a backup and restore', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sap-recovery-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const out = execFileSync(process.execPath, [path.resolve('scripts/check-account-recovery.mjs')], { cwd: dir, env: { ...process.env, SAP_ROOT: path.resolve('.') }, encoding: 'utf8' });
  assert.match(out, /PASS/);
});

test('a database from a newer version is refused, not changed', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sap-newer-'));
  const cwd = process.cwd();
  const { DatabaseSync } = await import('node:sqlite');
  fs.mkdirSync(path.join(dir, 'data'));
  const db = new DatabaseSync(path.join(dir, 'data', 'app.sqlite'));
  db.exec('PRAGMA user_version=2');
  db.close();
  const { appDb } = await import('../lib/db.js');
  process.chdir(dir);
  try { assert.throws(appDb, /newer version/); }
  finally { process.chdir(cwd); fs.rmSync(dir, { recursive: true, force: true }); }
});
