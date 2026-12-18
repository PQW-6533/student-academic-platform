import fs from 'node:fs';
import path from 'node:path';

// A missing store is empty. Propagate parse and I/O errors to avoid data loss.
export function readRecords(file) {
  try {
    const records = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!records || typeof records !== 'object' || Array.isArray(records)) throw new Error('Invalid store');
    return Object.assign(Object.create(null), records);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
    return Object.create(null);
  }
}

export function writeRecords(file, records) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(records, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file);
}
