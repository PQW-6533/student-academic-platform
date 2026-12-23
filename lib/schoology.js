import { catalogConflict } from './gradebook.js';
// Minimal Schoology REST client using a user's personal API key (two-legged OAuth 1.0a).
// Personal keys come from https://<district>.schoology.com/api and act as that user,
// so no browser login is needed after the key is saved.
import crypto from 'node:crypto';

const API = 'https://api.schoology.com/v1';

const enc = (s) =>
  encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());

function authHeader(key, secret, token = '', tokenSecret = '', verifier = '', callback = '') {
  // PLAINTEXT signature over HTTPS, as in Schoology's API docs.
  const p = {
    oauth_consumer_key: key,
    oauth_token: token,
    oauth_nonce: crypto.randomBytes(12).toString('hex'),
    oauth_timestamp: Math.floor(Date.now() / 1000).toString(),
    oauth_signature_method: 'PLAINTEXT',
    oauth_version: '1.0',
    oauth_signature: enc(secret) + '&' + enc(tokenSecret),
  };
  if (verifier) p.oauth_verifier = enc(verifier); // OAuth 1.0a: proves the student approved
  if (callback) p.oauth_callback = enc(callback); // OAuth 1.0a: where to send the student back
  return 'OAuth realm="Schoology API", ' + Object.entries(p).map(([k, v]) => `${k}="${v}"`).join(', ');
}

// Preserve long decimal strings. JSON numbers outside the safe range have
// already lost precision and must never be used to select a student or item.
export function validId(value) {
  return typeof value === 'string' ? /^[1-9]\d*$/.test(value)
    : Number.isSafeInteger(value) && value > 0;
}

// attachment.download_path as Schoology gives it; nothing else may be requested as a file.
export const FILE_PATH = /^https:\/\/api\.schoology\.com\/v1\/(attachment|submission)\/[1-9]\d{0,19}\/(source|conversion)\/[\w-]{1,120}(\.[\w-]{1,12})?$/;

const nonnegativeInteger = value => value === 0 || value === '0' || validId(value);

export class SchoologyError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export class Schoology {
  // key/secret: a personal API key (two-legged), or the site's app key plus a
  // student's access token/tokenSecret from "Sign in with Schoology" (three-legged).
  constructor(key, secret, token = '', tokenSecret = '') {
    this.key = key;
    this.secret = secret;
    this.token = token;
    this.tokenSecret = tokenSecret;
  }

  async request(method, path, { body, contentType, accept = 'application/json', upload = false } = {}) {
    const apiOrigin = new URL(API).origin;
    const allowed = (process.env.SCHOOLOGY_UPLOAD_ORIGINS || '').split(',').map(s => s.trim());
    let url = new URL(path.startsWith('/') ? API + path : path);
    const remaining = (this.deadline ?? Infinity) - Date.now();
    if (remaining <= 0) throw new SchoologyError(504, 'Sync timed out');
    const signal = AbortSignal.timeout(Math.min(remaining, upload ? 60_000 : 12_000));
    for (let hop = 0; hop < 5; hop++) {
      const signed = url.origin === apiOrigin;
      if (url.protocol !== 'https:' || url.username || url.password ||
          (!signed && !(upload && allowed.includes(url.origin)))) {
        throw new SchoologyError(502, 'Untrusted Schoology destination');
      }
      const headers = { Accept: accept };
      if (signed) headers.Authorization = authHeader(this.key, this.secret, this.token, this.tokenSecret);
      if (body !== undefined) headers['Content-Type'] = contentType || 'application/json';
      const res = await fetch(url.href, { method, headers, body, redirect: 'manual', signal });
      if ([301, 302, 303, 307, 308].includes(res.status) && res.headers.has('location')) {
        await res.body?.cancel();
        if (method === 'POST' && res.status !== 303)
          throw new SchoologyError(502, 'Cannot replay a Schoology write');
        url = new URL(res.headers.get('location'), url);
        if (res.status === 303) {
          method = 'GET';
          body = undefined;
        }
        continue;
      }
      if (!res.ok) {
        await res.body?.cancel();
        throw new SchoologyError(res.status, 'Schoology request failed');
      }
      if (upload) {
        await res.body?.cancel();
        return {};
      }
      const text = await res.text();
      if (path === '/upload' && /^\s*<\?xml|^\s*<result>/.test(text)) {
        const value = tag => text.match(new RegExp('<' + tag + '>([^<]+)</' + tag + '>'))?.[1];
        return { id: value('id'), upload_location: value('upload_location')?.replaceAll('&amp;', '&') };
      }
      let data;
      try { data = JSON.parse(text); } catch { /* invalid upstream payload */ }
      if (!data || typeof data !== 'object' || Array.isArray(data) || data.error || data.errors)
        throw new SchoologyError(502, 'Invalid Schoology response');
      return data;
    }
    throw new SchoologyError(502, 'Too many Schoology redirects');
  }

  get(path) {
    return this.request('GET', path);
  }

  post(path, obj) {
    return this.request('POST', path, { body: JSON.stringify(obj) });
  }

  /**
   * A course file, assignment attachment or turned-in file -> Schoology's temporary signed link to it
   * (the browser downloads straight from Schoology's file server; the key stays here).
   * Schoology refuses some files (403): those are only available on its own site.
   */
  async fileLink(path) {
    if (typeof path !== 'string' || !FILE_PATH.test(path)) throw new SchoologyError(400, 'Not a Schoology file');
    const res = await fetch(path, { redirect: 'manual', signal: AbortSignal.timeout(12_000),
      headers: { Accept: '*/*', Authorization: authHeader(this.key, this.secret, this.token, this.tokenSecret) } });
    await res.body?.cancel();
    if (res.status === 403 || res.status === 404) throw new SchoologyError(404, 'Schoology does not allow this file to be opened here');
    const to = res.headers.get('location');
    let url;
    try { url = new URL(to); } catch { throw new SchoologyError(502, 'Could not get the file from Schoology'); }
    if (url.origin !== 'https://files-cdn.schoology.com' || url.username || url.password) throw new SchoologyError(502, 'Untrusted Schoology destination');
    return url.href;
  }

  /** Upload one file to Schoology's temporary storage; returns its file id. */
  async uploadFile(filename, bytes, mime, active = () => true) {
    const md5 = crypto.createHash('md5').update(bytes).digest('hex');
    const slot = await this.post('/upload', { filename, filesize: bytes.length, md5_checksum: md5 });
    if (typeof slot.upload_location !== 'string' || !slot.upload_location || !validId(slot.id)) throw new SchoologyError(502, 'Schoology did not give an upload slot');
    if (!active()) return null;
    await this.request('PUT', slot.upload_location, { upload: true, body: bytes, contentType: mime || 'application/octet-stream' });
    return String(slot.id);
  }

  /** Turn in uploaded files for an assignment (one new revision). */
  submitFiles(sectionId, gradeItemId, fileIds) {
    return this.post(`/sections/${sectionId}/submissions/${gradeItemId}/file`, { 'file-attachment': { id: fileIds.map(String) } });
  }

  /** Turn in typed text for an assignment. */
  submitText(sectionId, gradeItemId, text) {
    return this.post(`/sections/${sectionId}/submissions/${gradeItemId}/create`, { body: text });
  }

  /** This user's revisions for an assignment, newest first. */
  async submissions(sectionId, gradeItemId, uid) {
    const r = await this.get(`/sections/${sectionId}/submissions/${gradeItemId}/${uid}`);
    const empty = r.total === 0 || r.total === '0';
    if (empty && r.revision === undefined && !r.links?.next) return [];
    const rows = r.revision;
    const matches = (value, expected) => value == null || (validId(value) && String(value) === String(expected));
    if (!Array.isArray(rows) || r.links?.next ||
        (r.total != null && (!nonnegativeInteger(r.total) || Number(r.total) !== rows.length)) ||
        rows.some(v => !validId(v?.revision_id) ||
          !matches(v.uid, uid) || !matches(v.section_id, sectionId) || !matches(v.grade_item_id, gradeItemId)) ||
        new Set(rows.map(v => String(v.revision_id))).size !== rows.length) {
      throw new SchoologyError(502, 'Invalid or incomplete revision history');
    }
    return rows;
  }

  async me() {
    const user = await this.get('/users/me');
    const uid = user.uid ?? user.id;
    if (!validId(uid)) throw new SchoologyError(502, 'Missing user identity');
    if (this.expectedUid != null && String(uid) !== String(this.expectedUid))
      throw new SchoologyError(409, 'Account identity changed');
    return { ...user, uid };
  }

  async pages(path, key, field) {
    const rows = new Map();
    let start = 0;
    let expected = 0;
    const limit = 200;
    for (let page = 0; page < 50; page++) {
      const data = await this.get(path + '?start=' + start + '&limit=' + limit);
      const items = data[key];
      if (!Array.isArray(items)) throw new SchoologyError(502, 'Missing collection');
      const count = rows.size;
      for (const item of items) {
        if (!nonnegativeInteger(item?.[field])) throw new SchoologyError(502, 'Invalid collection ID');
        const keyId=String(item[field]);
        const prior=rows.get(keyId);
        rows.set(keyId,key==='assignment' && prior && catalogConflict(prior,item)
          ? {...item,catalogConflict:true} : item);
      }
      // Schoology applies the assignment limit separately to final and non-final items.
      const finals = key === 'assignment' ? items.filter(a => String(a.is_final) === '1').length : 0;
      const width = Math.max(finals, items.length - finals);
      // Some responses only include the total on the first page.
      if (data.total != null) {
        const total = Number(data.total);
        if (!nonnegativeInteger(data.total) || !Number.isSafeInteger(total)) throw new SchoologyError(502, 'Invalid page total');
        expected = Math.max(expected, total);
      }
      const more = data.links?.next || expected > rows.size;
      if (items.length && count === rows.size) throw new SchoologyError(502, 'Repeated page');
      if (!more && width < limit) return [...rows.values()];
      if (!width) throw new SchoologyError(502, 'Incomplete page');
      start += width;
    }
    throw new SchoologyError(502, 'Page limit exceeded');
  }

  section(id) { return this.get('/sections/' + id); }

  sections(uid) {
    return this.pages('/users/' + uid + '/sections', 'section', 'id');
  }

  assignments(sectionId) {
    return this.pages('/sections/' + sectionId + '/assignments', 'assignment', 'id');
  }

  grades(uid) {
    return this.pages('/users/' + uid + '/grades', 'section', 'section_id');
  }
}

// --- "Sign in with Schoology" (three-legged OAuth 1.0a) ---
const parseForm = (t) => Object.fromEntries(new URLSearchParams(t));

/** Step 1: ask Schoology for a temporary request token. */
export async function requestToken(appKey, appSecret, callback = '') {
  const r = await fetch(API + '/oauth/request_token', { headers: { Authorization: authHeader(appKey, appSecret, '', '', '', callback) } });
  const t = await r.text();
  if (!r.ok) throw new SchoologyError(r.status, 'Schoology request_token failed: ' + t.slice(0, 200));
  const f = parseForm(t);
  return { token: f.oauth_token, tokenSecret: f.oauth_token_secret };
}

/** Step 2: where the student approves access (Schoology handles the Microsoft login). */
export const authorizeUrl = (domain, token, callback) =>
  `https://${domain}/oauth/authorize?oauth_token=${enc(token)}&oauth_callback=${enc(callback)}`;

/** Step 3: trade the approved request token for the student's access token. */
export async function accessToken(appKey, appSecret, token, tokenSecret, verifier = '') {
  const r = await fetch(API + '/oauth/access_token', { headers: { Authorization: authHeader(appKey, appSecret, token, tokenSecret, verifier) } });
  const t = await r.text();
  if (!r.ok) throw new SchoologyError(r.status, 'Schoology access_token failed: ' + t.slice(0, 200));
  const f = parseForm(t);
  return { token: f.oauth_token, tokenSecret: f.oauth_token_secret };
}
