// Minimal Schoology REST client using a user's personal API key (two-legged OAuth 1.0a).
// Personal keys come from https://<district>.schoology.com/api and act as that user,
// so no browser login is needed after the key is saved.
import crypto from 'node:crypto';

const API = 'https://api.schoology.com/v1';

const enc = (s) =>
  encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());

function authHeader(key, secret) {
  // PLAINTEXT signature over HTTPS, as in Schoology's API docs.
  const p = {
    oauth_consumer_key: key,
    oauth_token: '',
    oauth_nonce: crypto.randomBytes(12).toString('hex'),
    oauth_timestamp: Math.floor(Date.now() / 1000).toString(),
    oauth_signature_method: 'PLAINTEXT',
    oauth_version: '1.0',
    oauth_signature: enc(secret) + '&',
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
  constructor(key, secret) {
    this.key = key;
    this.secret = secret;
  }

  async get(path) {
    let url = path.startsWith('http') ? path : API + path;
    // Schoology answers some calls (e.g. /users/me) with a 303; follow it by hand
    // so every hop gets a fresh Authorization header.
    for (let hop = 0; hop < 5; hop++) {
      const res = await fetch(url, {
        headers: { Authorization: authHeader(this.key, this.secret), Accept: 'application/json' },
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
