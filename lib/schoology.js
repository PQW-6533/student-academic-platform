// Minimal Schoology REST client using a user's personal API key (two-legged OAuth 1.0a).
// Personal keys come from https://<district>.schoology.com/api and act as that user,
// so no browser login is needed after the key is saved.
import crypto from 'node:crypto';

const API = 'https://api.schoology.com/v1';

const enc = (s) =>
  encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());

function authHeader(key, secret, token = '', tokenSecret = '') {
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

  async get(path) {
    let url = path.startsWith('http') ? path : API + path;
    // Schoology answers some calls (e.g. /users/me) with a 303; follow it by hand
    // so every hop gets a fresh Authorization header.
    for (let hop = 0; hop < 5; hop++) {
      const res = await fetch(url, {
        headers: { Authorization: authHeader(this.key, this.secret, this.token, this.tokenSecret), Accept: 'application/json' },
        redirect: 'manual',
      });
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        url = new URL(res.headers.get('location'), url).toString();
        continue;
      }
      const text = await res.text();
      if (!res.ok) {
        throw new SchoologyError(res.status, `Schoology ${res.status} on ${new URL(url).pathname}: ${text.slice(0, 200)}`);
      }
      return text ? JSON.parse(text) : {};
    }
    throw new SchoologyError(508, 'Too many redirects from Schoology');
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
export async function requestToken(appKey, appSecret) {
  const r = await fetch(API + '/oauth/request_token', { headers: { Authorization: authHeader(appKey, appSecret) } });
  const t = await r.text();
  if (!r.ok) throw new SchoologyError(r.status, 'Schoology request_token failed: ' + t.slice(0, 200));
  const f = parseForm(t);
  return { token: f.oauth_token, tokenSecret: f.oauth_token_secret };
}

/** Step 2: where the student approves access (Schoology handles the Microsoft login). */
export const authorizeUrl = (domain, token, callback) =>
  `https://${domain}/oauth/authorize?oauth_token=${enc(token)}&oauth_callback=${enc(callback)}`;

/** Step 3: trade the approved request token for the student's access token. */
export async function accessToken(appKey, appSecret, token, tokenSecret) {
  const r = await fetch(API + '/oauth/access_token', { headers: { Authorization: authHeader(appKey, appSecret, token, tokenSecret) } });
  const t = await r.text();
  if (!r.ok) throw new SchoologyError(r.status, 'Schoology access_token failed: ' + t.slice(0, 200));
  const f = parseForm(t);
  return { token: f.oauth_token, tokenSecret: f.oauth_token_secret };
}
