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
  if (typeof OutlookCalendar !== 'undefined') OutlookCalendar.invalidate();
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
  if (typeof OutlookCalendar !== 'undefined') OutlookCalendar.invalidate();
  forgetLogin();
  document.body.replaceChildren();
  try { await request; } catch {
    sessionStorage.setItem('logout-warning', '1');
  }
  location.reload();
}

// Both dashboards ask the server which confirmation is required. Browser
// storage and the form never select an account or an authentication method.
function bindAccountDeletion(button, reportError) {
  const dialog = $('modal-disconnect');
  const form = $('disconnect-form');
  const password = $('disc-password');
  const confirmation = $('disc-confirm');
  const submit = $('disc-submit');
  let method;
  button.onclick = async () => {
    button.disabled = true;
    try {
      const account = await call('GET','/api/me/account');
      if (!['password','oauth'].includes(account.method)) throw Error('Unknown sign-in method');
      method = account.method;
      $('disc-account').textContent = account.username;
      $('disc-msg').textContent = '';
      password.disabled = $('disc-password-field').hidden = method !== 'password';
      confirmation.disabled = $('disc-confirm-field').hidden = method !== 'oauth';
      dialog.showModal();
      (method === 'password' ? password : confirmation).focus();
    } catch (error) {
      if (!leaving) reportError(error.message);
    } finally {
      button.disabled = false;
    }
  };
  $('disc-cancel').onclick = () => dialog.close();
  dialog.onclose = () => form.reset();
  form.onsubmit = async e => {
    e.preventDefault();
    if (submit.disabled || !dialog.open) return;
    const body = method === 'password' ? { password:password.value } : { confirm:confirmation.value };
    submit.disabled = true;
    try {
      const result = await call('DELETE','/api/me',body);
      if (!result.deleted) throw Error('Deletion was not confirmed');
      clearIdentity();
    } catch (error) {
      if (!leaving) $('disc-msg').textContent = error.message;
    } finally {
      form.reset();
      submit.disabled = false;
    }
  };
}
