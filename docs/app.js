const $ = (id) => document.getElementById(id);
let current = null;

// Where the API server is. Same server by default; on GitHub Pages (static only) it defaults to a
// server running on this device. Override once with ?api=https://your-server and it is remembered.
const apiParam = new URLSearchParams(location.search).get('api');
if (apiParam !== null) apiParam ? localStorage.setItem('api', apiParam.replace(/\/$/, '')) : localStorage.removeItem('api');
const API = localStorage.getItem('api') || (location.hostname.endsWith('github.io') ? 'http://127.0.0.1:3000' : '');

async function call(method, url, body) {
  let res;
  try {
    res = await fetch(API + url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new Error(`Can't reach the server${API ? ' at ' + API : ''}. Is it running?`);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

// Schoology dates are "YYYY-MM-DD HH:MM:SS" in school local time.
const parseDue = (s) => (s ? new Date(s.replace(' ', 'T')) : null);
const fmtDue = (d) => d.toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function item(a) {
  const li = document.createElement('li');
  const title = a.url ? Object.assign(document.createElement('a'), { href: a.url, target: '_blank', rel: 'noopener', textContent: a.title }) : document.createTextNode(a.title);
  if (a.grade != null) {
    const g = Object.assign(document.createElement('span'), { className: 'grade', textContent: a.maxPoints ? `${a.grade}/${a.maxPoints}` : a.grade });
    li.append(g);
  }
  li.append(title);
  const meta = Object.assign(document.createElement('div'), { className: 'meta', textContent: [a.course, a.dueDate && 'due ' + fmtDue(a.dueDate)].filter(Boolean).join(' · ') });
  li.append(meta);
  return li;
}

function fill(ul, rows, empty) {
  ul.replaceChildren(...(rows.length ? rows : [Object.assign(document.createElement('li'), { className: 'empty', textContent: empty })]));
}

function render(data) {
  $('who-name').textContent = data.user.name;
  const now = Date.now();
  const all = data.assignments.map((a) => ({ ...a, dueDate: parseDue(a.due) }));
  const upcoming = all.filter((a) => a.dueDate && a.dueDate >= now).sort((x, y) => x.dueDate - y.dueDate);
  const recent = all.filter((a) => a.dueDate && a.dueDate < now && now - a.dueDate < 14 * 864e5).sort((x, y) => y.dueDate - x.dueDate);
  fill($('upcoming'), upcoming.map(item), 'Nothing due.');
  fill($('recent'), recent.map(item), 'Nothing in the last two weeks.');
  fill($('courses'), data.courses.map((c) => {
    const li = document.createElement('li');
    if (c.grade != null) li.append(Object.assign(document.createElement('span'), { className: 'grade', textContent: c.grade }));
    li.append(c.title);
    if (c.error) li.append(Object.assign(document.createElement('div'), { className: 'meta', textContent: 'Could not load assignments' }));
    return li;
  }), 'No courses found.');
}

async function open(username, refresh = false) {
  $('login-msg').textContent = '';
  $('dash-msg').textContent = 'Loading…';
  try {
    const data = await call('GET', `/api/users/${encodeURIComponent(username)}/summary${refresh ? '?refresh=1' : ''}`);
    current = username;
    localStorage.setItem('username', username);
    $('login-view').hidden = true;
    $('dash-view').hidden = false;
    $('who').hidden = false;
    $('dash-msg').textContent = '';
    render(data);
  } catch (e) {
    $('dash-msg').textContent = '';
    if (current) $('dash-msg').textContent = e.message;
    else $('login-msg').textContent = e.message;
  }
}

function logout() {
  current = null;
  localStorage.removeItem('username');
  $('dash-view').hidden = true;
  $('who').hidden = true;
  $('login-view').hidden = false;
}

$('login-form').onsubmit = (e) => { e.preventDefault(); open($('login-username').value.trim()); };
$('register-form').onsubmit = async (e) => {
  e.preventDefault();
  $('reg-msg').textContent = 'Checking with Schoology…';
  try {
    const r = await call('POST', '/api/users', { username: $('reg-username').value, key: $('reg-key').value, secret: $('reg-secret').value });
    $('reg-secret').value = '';
    $('reg-msg').textContent = '';
    open(r.username);
  } catch (err) {
    $('reg-msg').textContent = err.message;
  }
};
$('refresh').onclick = () => current && open(current, true);
$('logout').onclick = logout;

const saved = localStorage.getItem('username');
if (saved) open(saved);
