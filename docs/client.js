// Shared by both dashboards. Only a fixed deployment can select the API.
localStorage.removeItem('api');
localStorage.removeItem('sap_done');
localStorage.removeItem('name');
const API = location.hostname.endsWith('.github.io') ? 'https://zimaos-1.tail78c82d.ts.net' : '';
let tabToken = localStorage.getItem('token');
const currentTab = () => tabToken === localStorage.getItem('token');

let leaving = false;
function resetPage() {
  leaving = true;
  document.body.replaceChildren();
  location.reload();
}
window.addEventListener('storage', () => { if (!currentTab()) resetPage(); });
window.addEventListener('pageshow', e => { if (e.persisted || !currentTab()) resetPage(); });

const positiveId = id => typeof id === 'string' ? /^[1-9]\d*$/.test(id) : Number.isSafeInteger(id) && id > 0;

async function call(method, url, body) {
  const owner = tabToken;
  if (leaving || !currentTab()) throw new Error('Account changed');
  const upload = url === '/api/me/upload';
  const submit = url === '/api/me/submit';
  const headers = {};
  if (owner && (url.startsWith('/api/me') || url === '/api/logout')) headers.Authorization = 'Bearer ' + owner;
  if (upload) {
    headers['X-Filename'] = encodeURIComponent(body.name);
    headers['Content-Type'] = body.type || 'application/octet-stream';
  } else if (body) headers['Content-Type'] = 'application/json';
  try {
    const res = await fetch(API + url, {
      method, headers, redirect: 'error', signal: AbortSignal.timeout(upload ? 90000 : url === '/api/logout' ? 5000 : 65000),
      body: upload ? body : JSON.stringify(body)
    });
    const data = await res.json();
    if (url !== '/api/logout' && (leaving || !currentTab() || owner !== tabToken)) throw new Error('Account changed');
    if (owner && res.status === 401 && data.code === 'signed_out' && url.startsWith('/api/me')) {
      clearIdentity();
    }
    if (submit && res.status === 503 && data.status === 'not_sent') {
      const message = typeof t === 'function' ? t('ti.blocked') : 'Could not check previous submissions. Nothing was sent.';
      throw Object.assign(new Error(message), {code: 'not_sent'});
    }
    if (!res.ok) throw Object.assign(new Error(data.error || 'HTTP ' + res.status), {code:data.code, status:res.status});
    if ((url === '/api/users' || url === '/api/login') && (typeof data.token !== 'string' || !data.token || typeof data.username !== 'string' || !data.username)) throw new Error();
    if (url.startsWith('/api/me/summary') &&
        (!positiveId(data.user?.uid) || !data.provider || !data.sync || !Array.isArray(data.assignments) || !Array.isArray(data.courses))) {
      throw new Error('Invalid summary');
    }
    if (submit && (res.status !== 200 || data.ok !== true || data.status !== 'confirmed' ||
        !positiveId(data.revisionId))) throw new Error();
    return data;
  } catch (err) {
    if (leaving || err.code === 'not_sent') throw err;
    if (submit) throw new Error(typeof t === 'function' ? t('ti.unknown') : 'Submission unconfirmed. Check Schoology before retrying.');
    if (err.status) throw err;
    throw new Error(typeof t === 'function' ? t('err.server') : 'Cannot reach the server.');
  }
}

// Summary in stages: the server sends one JSON line per stage (grades, each course's assignments,
// then the finished summary). onStage(summary) runs for each; resolves with the finished one.
// Falls back to the one-shot endpoint if the browser can't read a stream.
const validSummary = d => positiveId(d?.user?.uid) && d.provider && d.sync && Array.isArray(d.assignments) && Array.isArray(d.courses);
async function streamSummary(refresh, onStage) {
  const owner = tabToken;
  if (leaving || !currentTab()) throw new Error('Account changed');
  if (typeof ReadableStream === 'undefined' || typeof TextDecoder === 'undefined')
    return call('GET', '/api/me/summary' + (refresh ? '?refresh=1' : ''));
  let res;
  try {
    res = await fetch(API + '/api/me/summary/stream' + (refresh ? '?refresh=1' : ''), {
      headers: { Authorization: 'Bearer ' + owner }, redirect: 'error', signal: AbortSignal.timeout(65000) });
  } catch {
    throw new Error(typeof t === 'function' ? t('err.server') : 'Cannot reach the server.');
  }
  const stale = () => leaving || !currentTab() || owner !== tabToken;
  const fail = (data, status) => {
    if (owner && status === 401 && data.code === 'signed_out') clearIdentity();
    throw Object.assign(new Error(data.error || 'HTTP ' + status), { code: data.code, status });
  };
  if (!res.ok || !res.body) fail(await res.json().catch(() => ({})), res.status);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '', last = null;
  const handle = (text) => {
    if (!text.trim()) return;
    const data = JSON.parse(text);
    if (stale()) throw new Error('Account changed');
    if (data.error) fail(data, data.status || 502);
    if (!validSummary(data)) throw new Error('Invalid summary');
    last = data;
    if (data.partial) onStage(data);
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) { handle(buf.slice(0, nl)); buf = buf.slice(nl + 1); }
  }
  handle(buf);
  if (!last || last.partial) throw new Error(typeof t === 'function' ? t('err.server') : 'Cannot reach the server.');
  return last;
}

async function uploadOne(file) {
  const {id} = await call('POST', '/api/me/upload', file);
  if (!positiveId(id)) throw new Error('Missing upload ID');
  return id;
}

function signedIn(r) {
  tabToken = r.token;
  localStorage.setItem('token', r.token);
  localStorage.setItem('username', r.username);
  load();
}

function forgetLogin() {
  if (currentTab()) for (const key of ['token', 'username', 'name']) localStorage.removeItem(key);
  tabToken = null;
}

function clearIdentity() {
  forgetLogin();
  resetPage();
}

async function logout() {
  const request = call('POST', '/api/logout');
  leaving = true;
  forgetLogin();
  document.body.replaceChildren();
  try { await request; } catch {
    sessionStorage.setItem('logout-warning', '1');
  }
  location.reload();
}
