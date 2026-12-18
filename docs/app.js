const $ = (id) => document.getElementById(id);
const SCHOOLOGY_API_PAGE = 'https://troyschools.schoology.com/api';
let current = null; // username while signed in

// Where the API server is. Same server by default; on GitHub Pages (static only) it defaults to the
// team's ZimaOS server (public via Tailscale Funnel). Override once with ?api=https://your-server (remembered).
const TEAM_SERVER = 'https://zimaos-1.tail78c82d.ts.net';
const apiParam = new URLSearchParams(location.search).get('api');
if (apiParam !== null) apiParam ? localStorage.setItem('api', apiParam.replace(/\/$/, '')) : localStorage.removeItem('api');
const API = localStorage.getItem('api') || (location.hostname.endsWith('github.io') ? TEAM_SERVER : '');

async function call(method, url, body) {
  let res;
  try {
    const headers = {};
    if (body) headers['Content-Type'] = 'application/json';
    const token = localStorage.getItem('token');
    if (token) headers.Authorization = 'Bearer ' + token;
    res = await fetch(API + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new Error(`Can't reach the server${API ? ' at ' + API : ''}. Is it running?`);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `HTTP ${res.status}`), { code: data.code, status: res.status });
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
  if (a.canSubmit) {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'small secondary', textContent: submittedNow.has(a.id) ? 'Turned in ✓ (again?)' : 'Turn in' });
    b.onclick = () => openTurnIn(a);
    li.append(b);
  }
  return li;
}

// --- Turn in homework ---
const submittedNow = new Set(); // assignments turned in during this visit
let turnInFor = null;

function openTurnIn(a) {
  turnInFor = a;
  $('ti-title').textContent = a.title;
  $('ti-course').textContent = a.course + (a.dueDate ? ' · due ' + fmtDue(a.dueDate) : '');
  $('ti-files').value = '';
  $('ti-text').value = '';
  $('ti-msg').textContent = '';
  $('ti-msg').className = 'msg';
  $('ti-send').disabled = false;
  $('turnin').showModal();
}

async function uploadOne(file) {
  const token = localStorage.getItem('token');
  let res;
  try {
    res = await fetch(API + '/api/me/upload', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': file.type || 'application/octet-stream', 'X-Filename': encodeURIComponent(file.name) },
      body: file,
    });
  } catch {
    throw new Error("Can't reach the server. Is it running?");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Upload failed (HTTP ${res.status})`);
  return data.id;
}

$('ti-send').onclick = async () => {
  const a = turnInFor;
  const files = [...$('ti-files').files];
  const text = $('ti-text').value;
  if (!files.length && !text.trim()) {
    $('ti-msg').textContent = 'Pick a file or type your answer first.';
    return;
  }
  const big = files.find((f) => f.size > 25 * 1024 * 1024);
  if (big) {
    $('ti-msg').textContent = `${big.name} is bigger than 25 MB.`;
    return;
  }
  if (!confirm(`Turn this in to Schoology for "${a.title}"?\nYour teacher will see it.`)) return;
  $('ti-send').disabled = true;
  try {
    const fileIds = [];
    for (const [i, f] of files.entries()) {
      $('ti-msg').textContent = `Uploading ${i + 1}/${files.length}: ${f.name}…`;
      fileIds.push(await uploadOne(f));
    }
    $('ti-msg').textContent = 'Turning in…';
    const r = await call('POST', '/api/me/submit', { sectionId: a.sectionId, assignmentId: a.id, fileIds, text: fileIds.length ? undefined : text });
    submittedNow.add(a.id);
    $('ti-msg').className = 'ok';
    $('ti-msg').textContent = r.late ? 'Turned in (marked late by Schoology).' : 'Turned in! ✓';
    load(true);
  } catch (e) {
    $('ti-msg').className = 'msg';
    $('ti-msg').textContent = e.message;
    $('ti-send').disabled = false;
  }
};

function fill(ul, rows, empty) {
  ul.replaceChildren(...(rows.length ? rows : [Object.assign(document.createElement('li'), { className: 'empty', textContent: empty })]));
}

const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids.filter((k) => k !== null && k !== undefined && k !== false));
  return e;
};
const pct = (g) => (g === null || g === undefined ? '' : typeof g === 'number' || /^\d+(\.\d+)?$/.test(g) ? `${Math.round(Number(g) * 10) / 10}%` : String(g));
const pts = (i) => (i.grade === null ? '' : i.max ? `${i.grade}/${i.max}` : String(i.grade));

function renderGrades(courses) {
  const list = [...courses].sort((a, b) => (b.current - a.current) || a.title.localeCompare(b.title));
  const out = list.map((c) => {
    const d = el('details', { className: 'course' });
    d.append(el('summary', {}, el('span', { className: 'name', textContent: c.title }, !c.current && el('span', { className: 'past', textContent: 'past' })), el('span', { className: 'big', textContent: pct(c.grade) })));
    if (c.error) d.append(el('p', { className: 'meta', textContent: 'Could not load assignments for this course.' }));
    if (!c.gradebook || !c.gradebook.length) {
      d.append(el('p', { className: 'meta period', textContent: 'No grades yet.' }));
      return d;
    }
    for (const p of c.gradebook) {
      const box = el('div', { className: 'period' });
      box.append(el('h3', {}, el('span', { textContent: p.title }), el('span', { className: 'big', textContent: pct(p.grade) })));
      if (p.categories.length) box.append(el('div', { className: 'chips' }, ...p.categories.map((k) => el('span', { className: 'chip', textContent: `${k.title}: ${pct(k.grade)}` }))));
      const ul = el('ul', { className: 'list' });
      for (const i of p.items) {
        const title = i.url ? el('a', { href: i.url, target: '_blank', rel: 'noopener', textContent: i.title }) : document.createTextNode(i.title);
        ul.append(el('li', {},
          el('span', { className: 'grade', textContent: pts(i) }),
          title,
          i.status && el('span', { className: `status ${i.status}`, textContent: i.status }),
          el('div', { className: 'meta', textContent: [i.category, i.when && new Date(i.when).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })].filter(Boolean).join(' · ') }),
          i.comment && el('div', { className: 'comment', textContent: `“${i.comment}”` }),
        ));
      }
      if (!p.items.length) ul.append(el('li', { className: 'empty', textContent: 'No graded items.' }));
      box.append(ul);
      d.append(box);
    }
    return d;
  });
  $('courses').replaceChildren(...(out.length ? out : [el('p', { className: 'empty', textContent: 'No courses found.' })]));
}

function render(data) {
  $('who-name').textContent = data.user.name || '';
  const now = Date.now();
  const all = data.assignments.map((a) => ({ ...a, dueDate: parseDue(a.due) }));
  const upcoming = all.filter((a) => a.dueDate && a.dueDate >= now).sort((x, y) => x.dueDate - y.dueDate);
  const recent = all.filter((a) => a.dueDate && a.dueDate < now && now - a.dueDate < 14 * 864e5).sort((x, y) => y.dueDate - x.dueDate);
  fill($('upcoming'), upcoming.map(item), 'Nothing due.');
  fill($('recent'), recent.map(item), 'Nothing in the last two weeks.');
  renderGrades(data.courses);
}

function showLogin() {
  current = null;
  $('dash-view').hidden = true;
  $('who').hidden = true;
  $('login-view').hidden = false;
}

function signedIn(r) {
  localStorage.setItem('token', r.token);
  localStorage.setItem('username', r.username);
  load();
}

function showDashboard() {
  current = localStorage.getItem('username');
  $('disconnect').hidden = (current || '').startsWith('schoology:');
  $('login-view').hidden = true;
  $('dash-view').hidden = false;
  $('who').hidden = false;
}

// Signed in = this device has a session token. Only the server saying the session is
// over (signed_out) brings the sign-in screen back; other errors (Schoology or the
// server down, no internet) keep the dashboard and show the error there.
async function load(refresh = false) {
  showDashboard();
  $('dash-msg').textContent = 'Loading…';
  try {
    const data = await call('GET', `/api/me/summary${refresh ? '?refresh=1' : ''}`);
    $('dash-msg').textContent = '';
    if (data.user?.name) localStorage.setItem('name', data.user.name);
    render(data);
  } catch (e) {
    if (e.code === 'signed_out') {
      localStorage.removeItem('token');
      showLogin();
      $('login-msg').textContent = 'Your sign-in ended. Please sign in again.';
    } else {
      $('dash-msg').textContent = e.message + ' Tap Refresh to try again.';
    }
  }
}

$('login-form').onsubmit = async (e) => {
  e.preventDefault();
  $('login-msg').textContent = 'Signing in…';
  try {
    const r = await call('POST', '/api/login', { username: $('login-username').value, password: $('login-password').value });
    $('login-password').value = '';
    $('login-msg').textContent = '';
    signedIn(r);
  } catch (err) {
    $('login-msg').textContent = err.message;
    if (err.code === 'no_password') $('reg-username').value = $('login-username').value;
  }
};

$('register-form').onsubmit = async (e) => {
  e.preventDefault();
  if ($('reg-password').value !== $('reg-password2').value) {
    $('reg-msg').textContent = "The two passwords don't match.";
    return;
  }
  $('reg-msg').textContent = 'Checking with Schoology…';
  try {
    const r = await call('POST', '/api/users', { username: $('reg-username').value, key: $('reg-key').value, secret: $('reg-secret').value, password: $('reg-password').value });
    for (const id of ['reg-key', 'reg-secret', 'reg-password', 'reg-password2']) $(id).value = '';
    $('reg-msg').textContent = '';
    signedIn(r);
  } catch (err) {
    $('reg-msg').textContent = err.message;
  }
};

$('open-schoology').onclick = () => window.open(SCHOOLOGY_API_PAGE, '_blank', 'noopener');
$('help').onclick = () => $('guide').showModal();
$('guide').onclick = (e) => { if (e.target === $('guide')) $('guide').close(); }; // tap outside closes
$('refresh').onclick = () => load(true);

$('logout').onclick = async () => {
  await call('POST', '/api/logout').catch(() => {});
  localStorage.removeItem('token');
  localStorage.removeItem('name');
  showLogin();
};

$('disconnect').onclick = async () => {
  const pw = prompt('Delete your account and Schoology key from this site?\nEnter your password to confirm:');
  if (pw === null) return;
  try {
    await call('DELETE', '/api/me', { password: pw });
    localStorage.removeItem('token');
    localStorage.removeItem('username');
    showLogin();
    $('login-msg').textContent = 'Disconnected. Your key was deleted from this site.';
  } catch (err) {
    alert(err.message);
  }
};

// "Sign in with Schoology": the server sends us to Schoology and back with #sap_token=...
$('sgy-signin').onclick = () => {
  location.href = `${API}/api/oauth/start?return=${encodeURIComponent(location.origin + location.pathname)}`;
};

function takeSignInFromHash() {
  if (!location.hash.includes('sap_')) return;
  const h = new URLSearchParams(location.hash.slice(1));
  history.replaceState(null, '', location.pathname + location.search); // drop the token from the address bar
  if (h.get('sap_error')) $('sgy-msg').textContent = h.get('sap_error');
  if (h.get('sap_token')) {
    localStorage.setItem('token', h.get('sap_token'));
    localStorage.setItem('username', h.get('sap_user') || '');
  }
}

async function init() {
  takeSignInFromHash();
  call('GET', '/api/config')
    .then((c) => {
      if (!c.schoologySignIn) return;
      $('sgy-card').hidden = false;
      $('login-title').textContent = 'Or sign in with a username';
    })
    .catch(() => {});
  const u = localStorage.getItem('username') || '';
  if (!u.startsWith('schoology:')) $('login-username').value = u;
  if (localStorage.getItem('token')) {
    $('who-name').textContent = localStorage.getItem('name') || '';
    load();
  } else {
    showLogin();
  }
}
init();
