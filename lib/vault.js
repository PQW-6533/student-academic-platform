// Each user's Schoology key + secret is kept in its own encrypted file, data/keys/<username>.enc.
// The file's password is username + login password, so the server cannot open it on its own:
// it is only unlocked at sign-in, then re-sealed for the session with that session's random token
// (which only the user's browser holds).
// Cipher: AES-256-GCM; file key from scrypt(username + password, per-file salt).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DIR = path.resolve('data', 'keys');
const fileFor = (username) => path.join(DIR, `${username}.enc`);

function seal(key32, obj) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key32, iv);
  const ct = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') };
}

function open(key32, box) {
  const d = crypto.createDecipheriv('aes-256-gcm', key32, Buffer.from(box.iv, 'base64'), { authTagLength: 16 });
  d.setAuthTag(Buffer.from(box.tag, 'base64'));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(box.ct, 'base64')), d.final()]).toString('utf8'));
}

const fileKey = (username, password, salt) => crypto.scryptSync(username + password, salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });

/** Encrypt {key, secret} into data/keys/<username>.enc with username + password. */
export function lockKeys(username, password, creds) {
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
  const salt = crypto.randomBytes(16);
  const box = { v: 1, kdf: 'scrypt', salt: salt.toString('base64'), ...seal(fileKey(username, password, salt), creds) };
  const f = fileFor(username);
  fs.writeFileSync(f + '.tmp', JSON.stringify(box), { mode: 0o600 });
  fs.renameSync(f + '.tmp', f);
}

/** Decrypt a user's {key, secret}; null if the file is missing or the password is wrong. */
export function unlockKeys(username, password) {
  try {
    const box = JSON.parse(fs.readFileSync(fileFor(username), 'utf8'));
    return open(fileKey(username, password, Buffer.from(box.salt, 'base64')), box);
  } catch {
    return null;
  }
}

export const hasKeys = (username) => fs.existsSync(fileFor(username));
export const removeKeys = (username) => fs.rmSync(fileFor(username), { force: true });

// Session copies: sealed with a key derived from the session token (never stored on the server).
const sessionKey = (token) => crypto.createHash('sha256').update('sap-session-key:' + token).digest();
export const sealForSession = (token, creds) => seal(sessionKey(token), creds);
export function openForSession(token, box) {
  try {
    return open(sessionKey(token), box);
  } catch {
    return null;
  }
}

// The single-process store publishes the account record after updating the vault.
// If the record write fails, restore the previous encrypted bytes without decrypting.
export function saveAccountKeys(username, password, creds, publish) {
  const file = fileFor(username);
  let previous;
  try { previous = fs.readFileSync(file); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  lockKeys(username, password, creds);
  try {
    publish();
  } catch (error) {
    if (previous) {
      fs.writeFileSync(file + '.tmp', previous, { mode: 0o600 });
      fs.renameSync(file + '.tmp', file);
    } else removeKeys(username);
    throw error;
  }
}
