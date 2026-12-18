// Request safety: one place for the limits every request and upload must pass.
// Anything unexpected (unknown fields, wrong types, oversized values, odd formats, executables)
// is refused with a 4xx before it reaches the rest of the server.

export class InputError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (msg = 'Invalid request', status = 400) => { throw new InputError(status, msg); };

// --- client address ---
// Behind Tailscale Funnel every request arrives from the local proxy, which appends the real
// client to X-Forwarded-For. Trust that header only from a loopback peer, and only its last entry.
const LOOPBACK = /^(127\.\d+\.\d+\.\d+|::1|::ffff:127\.\d+\.\d+\.\d+)$/;
export function clientIp(req) {
  const peer = req.socket?.remoteAddress || 'unknown';
  if (!LOOPBACK.test(peer)) return peer;
  const fwd = String(req.headers?.['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean).pop();
  return fwd && fwd.length <= 64 && /^[0-9a-fA-F.:]+$/.test(fwd) ? fwd : peer;
}

// --- request line and headers ---
export const MAX_URL = 2048;
const METHODS = new Set(['GET', 'HEAD', 'POST', 'DELETE', 'OPTIONS']);
export function checkRequestLine(req) {
  if (!METHODS.has(req.method)) bad('Method not allowed', 405);
  if (typeof req.url !== 'string' || req.url.length > MAX_URL) bad('Address too long', 414);
  if (/[\u0000-\u001f\u007f]/.test(req.url)) bad('Invalid address');
}
/** JSON bodies must say so (or say nothing, for non-browser clients); forms and text are refused. */
export function checkJsonType(req) {
  const type = String(req.headers?.['content-type'] || '').toLowerCase();
  if (type && !/^application\/json\s*(;\s*charset=utf-8\s*)?$/.test(type)) bad('Send JSON (Content-Type: application/json)', 415);
}

// --- JSON shape ---
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
/** Reject deeply nested, huge or prototype-polluting JSON. */
export function checkJsonShape(value, { depth = 8, keys = 2000 } = {}) {
  let count = 0;
  (function walk(v, d) {
    if (d > depth) bad('Request is nested too deeply');
    if (Array.isArray(v)) { if (v.length > 1000) bad('List too long'); for (const x of v) walk(x, d + 1); return; }
    if (v && typeof v === 'object') {
      for (const k of Object.keys(v)) {
        if (FORBIDDEN_KEYS.has(k) || k.length > 100) bad('Invalid field name');
        if (++count > keys) bad('Too many fields');
        walk(v[k], d + 1);
      }
    }
  })(value, 0);
  return value;
}

// --- field rules ---
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/; // allows tab, newline, carriage return
export const rules = {
  /** Text up to max characters; no control characters (newlines allowed only if multiline). */
  text: (max, { min = 0, multiline = false, pattern = null } = {}) => (v) =>
    typeof v === 'string' && v.length >= min && v.length <= max && !CONTROL.test(v) &&
    (multiline || !/[\r\n]/.test(v)) && (!pattern || pattern.test(v)),
  id: () => (v) => (typeof v === 'string' ? /^[1-9]\d{0,19}$/.test(v) : Number.isSafeInteger(v) && v > 0),
  ids: (max) => (v) => Array.isArray(v) && v.length <= max && v.every(rules.id()),
  bool: () => (v) => typeof v === 'boolean',
};
/**
 * Check a JSON body against a schema {field: [rule, required]}. Unknown fields, missing
 * required ones and values that break a rule are all refused. Returns the body.
 */
export function fields(body, schema) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) bad();
  for (const k of Object.keys(body)) if (!Object.hasOwn(schema, k)) bad(`Unknown field: ${String(k).slice(0, 40)}`);
  for (const [k, [rule, required]] of Object.entries(schema)) {
    if (body[k] === undefined || body[k] === null) { if (required) bad(`Missing field: ${k}`); continue; }
    if (!rule(body[k])) bad(`Invalid ${k}`);
  }
  return body;
}

// --- uploads ---
// Executables and scripts that run on a computer when opened. Homework never needs these.
const BLOCKED_EXT = new Set(['exe', 'msi', 'msp', 'bat', 'cmd', 'com', 'scr', 'pif', 'cpl', 'dll', 'sys', 'ps1', 'psm1', 'vbs', 'vbe',
  'js', 'jse', 'wsf', 'wsh', 'hta', 'jar', 'apk', 'appx', 'msix', 'lnk', 'reg', 'iso', 'img', 'dmg', 'pkg', 'deb', 'rpm', 'sh', 'app', 'gadget', 'scf', 'url']);
const MAGIC = [
  [Buffer.from('MZ'), 'a Windows program'],
  [Buffer.from([0x7f, 0x45, 0x4c, 0x46]), 'a Linux program'],
  [Buffer.from([0xcf, 0xfa, 0xed, 0xfe]), 'a Mac program'],
  [Buffer.from([0xfe, 0xed, 0xfa, 0xcf]), 'a Mac program'],
  [Buffer.from([0xca, 0xfe, 0xba, 0xbe]), 'a program'],
  [Buffer.from('#!'), 'a script'],
];
/** -> a safe file name, or throws. */
export function uploadName(raw) {
  let name;
  try { name = decodeURIComponent(String(raw ?? '')); } catch { bad('Invalid file name'); }
  name = name.replace(/[\\/]/g, '_').replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (!name || name.length > 200 || /^\.+$/.test(name)) bad('Invalid file name');
  const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
  if (BLOCKED_EXT.has(ext)) bad(`.${ext} files can't be turned in here (programs and scripts are blocked)`, 415);
  return name;
}
export function uploadType(raw) {
  const t = String(raw || '').toLowerCase().split(';')[0].trim();
  return /^[a-z0-9][a-z0-9!#$&^_.+-]{0,63}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,63}$/.test(t) ? t : 'application/octet-stream';
}
export function uploadBytes(bytes) {
  if (!bytes.length) bad('The file is empty');
  for (const [magic, what] of MAGIC) if (bytes.subarray(0, magic.length).equals(magic)) bad(`This file looks like ${what}; it can't be turned in here`, 415);
}

// --- response headers ---
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; " +
  "connect-src 'self'; font-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
/** Headers for every response (merged into writeHead). */
export function securityHeaders(req, { html = false, legacyInline = false } = {}) {
  const h = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
  };
  if (String(req?.headers?.['x-forwarded-proto'] || '') === 'https') h['Strict-Transport-Security'] = 'max-age=15552000';
  if (html) h['Content-Security-Policy'] = legacyInline ? CSP.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'") : CSP;
  return h;
}
