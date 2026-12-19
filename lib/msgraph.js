// Microsoft sign-in (OAuth 2.0 auth code + PKCE) and the few Microsoft Graph (OneDrive) calls
// the site needs. With MS_MOCK=1 a built-in sample drive stands in for OneDrive, so the whole
// feature can be built and tested before the school approves the app.
// Docs: https://learn.microsoft.com/graph/api/driveitem-list-children
import crypto from 'node:crypto';
import { blankDocx } from './docx.js';
import { sampleRows } from './outlook.js';

const LOGIN = 'https://login.microsoftonline.com/organizations/oauth2/v2.0';
const GRAPH = 'https://graph.microsoft.com/v1.0';
export const MS_SCOPES = 'openid profile offline_access User.Read Files.ReadWrite';
// Asked only when the server turns the Outlook calendar on: a permission the school hasn't approved
// would block the whole Microsoft sign-in. ReadBasic leaves out descriptions and attachments.
const scopes = (cfg) => MS_SCOPES + (cfg.calendar ? ' Calendars.ReadBasic' : '');

export class GraphError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function msConfig(env = process.env) {
  const mock = env.MS_MOCK === '1';
  const clientId = env.MS_CLIENT_ID || '';
  const secret = env.MS_CLIENT_SECRET || '';
  return { mock, clientId, secret, enabled: mock || Boolean(clientId && secret), calendar: mock || env.MS_CALENDAR === '1' };
}

const b64url = (buf) => Buffer.from(buf).toString('base64url');
export const newVerifier = () => b64url(crypto.randomBytes(32));
const challenge = (verifier) => b64url(crypto.createHash('sha256').update(verifier).digest());

/** Where to send the browser to sign in. */
export function authorizeUrl(cfg, redirectUri, state, verifier) {
  return LOGIN + '/authorize?' + new URLSearchParams({
    client_id: cfg.clientId, response_type: 'code', redirect_uri: redirectUri, response_mode: 'query',
    scope: scopes(cfg), state, code_challenge: challenge(verifier), code_challenge_method: 'S256', prompt: 'select_account',
  });
}

async function tokenRequest(cfg, params) {
  const res = await fetch(LOGIN + '/token', {
    method: 'POST', signal: AbortSignal.timeout(15000),
    body: new URLSearchParams({ client_id: cfg.clientId, client_secret: cfg.secret, scope: scopes(cfg), ...params }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) throw data.error === 'invalid_grant' ? new GraphError(401, 'Microsoft sign-in expired') : new GraphError(502, 'Microsoft sign-in failed');
  return { access: data.access_token, refresh: data.refresh_token || params.refresh_token || '', exp: Date.now() + (Number(data.expires_in) || 3600) * 1000 };
}
export const exchangeCode = (cfg, code, redirectUri, verifier) =>
  tokenRequest(cfg, { grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: verifier });

// --- shared helpers ---
/** Graph driveItem -> the small shape the page uses. */
export function shapeItem(it) {
  const name = String(it.name || '');
  return {
    id: String(it.id), name, kind: it.folder ? 'folder' : 'file',
    webUrl: /^https:\/\//.test(it.webUrl || '') ? it.webUrl : null,
    modified: it.lastModifiedDateTime || null, size: Number(it.size) || 0,
    ext: it.folder ? '' : (name.match(/\.([a-z0-9]{1,8})$/i)?.[1] || '').toLowerCase(),
    count: it.folder ? Number(it.folder.childCount) || 0 : null,
  };
}
// OneDrive names can't contain these; keep names readable and short.
export const safeName = (s, max = 80) => String(s || '').replace(/[\\/:*?"<>|#%\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').slice(0, max) || 'Untitled';
const encodePath = (p) => p.split('/').map(encodeURIComponent).join('/');
const shareId = (url) => 'u!' + b64url(Buffer.from(url)).replace(/=+$/, '');

// --- real Graph ---
const refreshing = new Map(); // connection key -> the one token refresh in progress
export class Graph {
  /**
   * conn is one Microsoft sign-in of one device, read from the session store every time:
   *   key                unique to this sign-in (a later reconnection has another)
   *   read()             its tokens {access, refresh, exp}, or null once disconnected, replaced or signed out
   *   save(next, prev)   store refreshed tokens only if prev is still what's stored; true if saved
   */
  constructor(cfg, conn) { this.cfg = cfg; this.conn = conn; this.used = null; }

  async token() {
    const tokens = this.conn.read();
    if (!tokens) throw new GraphError(401, 'Microsoft was disconnected');
    this.used = tokens; // what a 401 is about (see endMs in server.js)
    if (tokens.exp - Date.now() > 60_000) return tokens.access;
    if (!tokens.refresh) throw new GraphError(401, 'Microsoft sign-in expired');
    // Requests at the same time share one refresh: Microsoft may replace the refresh token each time.
    let job = refreshing.get(this.conn.key);
    if (!job) {
      job = tokenRequest(this.cfg, { grant_type: 'refresh_token', refresh_token: tokens.refresh })
        .then((next) => this.conn.save(next, tokens)).finally(() => refreshing.delete(this.conn.key));
      refreshing.set(this.conn.key, job);
    }
    await job;
    const now = this.conn.read(); // null if the student disconnected, reconnected or signed out meanwhile
    if (!now) throw new GraphError(401, 'Microsoft was disconnected');
    this.used = now;
    return now.access;
  }

  async req(method, path, { body, type, raw = false, prefer } = {}) {
    const url = path.startsWith('https://') ? path : GRAPH + path;
    if (!url.startsWith(GRAPH + '/')) throw new GraphError(502, 'Untrusted Microsoft destination');
    const headers = { Authorization: 'Bearer ' + await this.token() };
    if (prefer) headers.Prefer = prefer;
    if (body !== undefined) headers['Content-Type'] = type || 'application/json';
    const res = await fetch(url, { method, headers, body: type || body === undefined ? body : JSON.stringify(body), signal: AbortSignal.timeout(20000), redirect: raw ? 'follow' : 'error' });
    if (res.status === 401) throw new GraphError(401, 'Microsoft sign-in expired');
    if (res.status === 403) throw new GraphError(403, 'Microsoft does not allow this for your account');
    if (res.status === 404) throw new GraphError(404, 'Not found in OneDrive');
    if (!res.ok) throw new GraphError(502, 'Microsoft request failed (' + res.status + ')');
    return raw ? Buffer.from(await res.arrayBuffer()) : res.status === 204 ? null : res.json();
  }

  async me() {
    const u = await this.req('GET', '/me?$select=id,displayName');
    return { id: String(u.id), name: u.displayName || '' };
  }
  async children(folderId = 'root') {
    const sel = '?$select=id,name,folder,file,webUrl,size,lastModifiedDateTime&$top=200&$orderby=name';
    const base = folderId === 'root' ? '/me/drive/root/children' : `/me/drive/items/${encodeURIComponent(folderId)}/children`;
    const out = [];
    let next = base + sel;
    for (let page = 0; next && page < 5; page++) {
      const r = await this.req('GET', next);
      out.push(...(r.value || []));
      next = r['@odata.nextLink'] || null;
    }
    return out.map(shapeItem);
  }
  async search(q) {
    const r = await this.req('GET', `/me/drive/root/search(q='${encodeURIComponent(q.replace(/'/g, "''"))}')?$top=50`);
    return (r.value || []).map(shapeItem);
  }
  async item(id) { return shapeItem(await this.req('GET', `/me/drive/items/${encodeURIComponent(id)}`)); }
  /** A OneDrive/SharePoint share link the student pasted -> the item, or null if it isn't one we can read. */
  async fromShareUrl(url) {
    try { return shapeItem(await this.req('GET', `/shares/${shareId(url)}/driveItem`)); } catch { return null; }
  }
  /** Create School/<course>/<name>.docx (renamed by OneDrive if it exists). */
  async createDocx(folderPath, name, title) {
    const path = encodePath(`${folderPath}/${name}`);
    const it = await this.req('PUT', `/me/drive/root:/${path}:/content?@microsoft.graph.conflictBehavior=rename`,
      { body: blankDocx(title), type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
    return shapeItem(it);
  }
  /** Events of the main calendar between two instants, repeating ones already spelled out: {rows, complete}. */
  async calendarView({ start, end }) {
    const rows = [];
    let next = '/me/calendarView?' + new URLSearchParams({ startDateTime: start, endDateTime: end, $top: '100', $orderby: 'start/dateTime',
      $select: 'id,subject,start,end,isAllDay,isCancelled,showAs,type,location,webLink' });
    for (let page = 0; next && page < 10; page++) {
      const r = await this.req('GET', next, { prefer: 'outlook.timezone="UTC"' });
      if (!Array.isArray(r?.value)) throw new GraphError(502, 'Unexpected answer from Outlook');
      rows.push(...r.value);
      next = r['@odata.nextLink'] || null;
    }
    return { rows, complete: !next };
  }
  /** File contents; Word files converted to PDF for turning in. */
  async download(id, asPdf = false) {
    return this.req('GET', `/me/drive/items/${encodeURIComponent(id)}/content${asPdf ? '?format=pdf' : ''}`, { raw: true });
  }
}

// --- mock Graph (MS_MOCK=1): a per-student sample drive kept in memory ---
const mockDrives = new Map();
function mockDrive(owner) {
  if (mockDrives.has(owner)) return mockDrives.get(owner);
  const items = new Map();
  let n = 0;
  const add = (parent, name, folder = false, size = 0) => {
    const id = 'mock-' + (++n);
    const day = new Date(Date.UTC(2026, 11, 1 + (n % 17), 15)).toISOString();
    items.set(id, { id, name, parent, folder: folder ? { childCount: 0 } : undefined, file: folder ? undefined : {}, size, lastModifiedDateTime: day,
      webUrl: `https://mock.onedrive.invalid/${id}/${encodeURIComponent(name)}` });
    if (parent !== 'root') items.get(parent).folder.childCount++;
    return id;
  };
  const school = add('root', 'School', true);
  const bio = add(school, 'Biology', true);
  add(bio, '2026 Unit 7 Note Outline copy.docx', false, 24576);
  add(bio, 'Photosynthesis lab report.docx', false, 18342);
  const eng = add(school, 'English 9', true);
  add(eng, 'Essay draft - Of Mice and Men.docx', false, 31220);
  const nb = add('root', 'Notability', true);
  add(nb, 'Geometry notes 12-10.pdf', false, 812000);
  add(nb, 'Japanese vocab 2か.pdf', false, 455000);
  add('root', 'Resume.docx', false, 15000);
  const drive = { items, add };
  mockDrives.set(owner, drive);
  return drive;
}

export class MockGraph {
  constructor(owner) { this.drive = mockDrive(owner); }
  async me() { return { id: 'mock-user', name: 'Sample account (test mode)' }; }
  async calendarView(range) { return { rows: sampleRows(range), complete: true }; }
  async children(folderId = 'root') {
    if (folderId !== 'root' && !this.drive.items.get(folderId)?.folder) throw new GraphError(404, 'Not found in OneDrive');
    return [...this.drive.items.values()].filter((i) => i.parent === folderId).map(shapeItem)
      .sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'folder' ? -1 : 1));
  }
  async search(q) {
    const s = q.toLowerCase();
    return [...this.drive.items.values()].filter((i) => i.name.toLowerCase().includes(s)).map(shapeItem);
  }
  async item(id) {
    const it = this.drive.items.get(id);
    if (!it) throw new GraphError(404, 'Not found in OneDrive');
    return shapeItem(it);
  }
  async fromShareUrl(url) {
    const id = /^https:\/\/mock\.onedrive\.invalid\/(mock-\d+)\//.exec(url)?.[1];
    return id && this.drive.items.has(id) ? shapeItem(this.drive.items.get(id)) : null;
  }
  async createDocx(folderPath, name, title) {
    let parent = 'root';
    for (const part of folderPath.split('/').filter(Boolean)) {
      const found = [...this.drive.items.values()].find((i) => i.parent === parent && i.folder && i.name === part);
      parent = found ? found.id : this.drive.add(parent, part, true);
    }
    let final = name, k = 1;
    const taken = (nm) => [...this.drive.items.values()].some((i) => i.parent === parent && i.name === nm);
    while (taken(final)) final = name.replace(/(\.docx)$/i, ` ${k++}$1`);
    const bytes = blankDocx(title);
    return shapeItem(this.drive.items.get(this.drive.add(parent, final, false, bytes.length)));
  }
  async download(id) {
    const it = this.drive.items.get(id);
    if (!it || it.folder) throw new GraphError(404, 'Not found in OneDrive');
    return Buffer.from('%PDF-1.4\n% sample file from the test drive\n');
  }
}
