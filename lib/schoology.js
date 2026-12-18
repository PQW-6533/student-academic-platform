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

  /** Signed request; follows redirects by hand so every hop gets a fresh Authorization header. */
  async request(method, path, { body, contentType, accept = 'application/json' } = {}) {
    let url = path.startsWith('http') ? path : API + path;
    for (let hop = 0; hop < 5; hop++) {
      const headers = { Authorization: authHeader(this.key, this.secret, this.token, this.tokenSecret), Accept: accept };
      if (body !== undefined) headers['Content-Type'] = contentType || 'application/json';
      const res = await fetch(url, { method, headers, body, redirect: 'manual' });
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        url = new URL(res.headers.get('location'), url).toString();
        if (res.status === 303) {
          method = 'GET';
          body = undefined;
        }
        continue;
      }
      const text = await res.text();
      if (!res.ok) {
        throw new SchoologyError(res.status, `Schoology ${res.status} on ${new URL(url).pathname}: ${text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200)}`);
      }
      if (!text) return {};
      try {
        return JSON.parse(text);
      } catch {
        // a few endpoints answer in XML even when asked for JSON: pull out the simple tags
        return Object.fromEntries([...text.matchAll(/<(\w+)>([^<]*)<\/\1>/g)].map((m) => [m[1], m[2]]));
      }
    }
    throw new SchoologyError(508, 'Too many redirects from Schoology');
  }

  get(path) {
    return this.request('GET', path);
  }

  post(path, obj) {
    return this.request('POST', path, { body: JSON.stringify(obj) });
  }

  /** Upload one file to Schoology's temporary storage; returns its file id. */
  async uploadFile(filename, bytes, mime) {
    const md5 = crypto.createHash('md5').update(bytes).digest('hex');
    const slot = await this.post('/upload', { filename, filesize: bytes.length, md5_checksum: md5 });
    if (!slot.upload_location || !slot.id) throw new SchoologyError(502, 'Schoology did not give an upload slot');
    await this.request('PUT', slot.upload_location, { body: bytes, contentType: mime || 'application/octet-stream' });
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
    const r = await this.get(`/sections/${sectionId}/submissions/${gradeItemId}/${uid}?with_attachments=1`);
    return r.revision || [];
  }

  me() {
    return this.get('/users/me');
  }

  async sections(uid) {
    const r = await this.get(`/users/${uid}/sections`);
    return r.section || [];
  }

  async assignments(sectionId) {
    const r = await this.get(`/sections/${sectionId}/assignments?start=0&limit=200`);
    return r.assignment || [];
  }

  async grades(uid) {
    const r = await this.get(`/users/${uid}/grades`);
    return r.section || [];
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
