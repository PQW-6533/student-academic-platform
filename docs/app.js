const $ = (id) => document.getElementById(id);
const SCHOOLOGY_API_PAGE = 'https://troyschools.schoology.com/api';
const SCHOOLOGY_HOME = 'https://troyschools.schoology.com/home';
const HOUR = 3600000;
const DAY = 86400000;

// Where the API server is. Same server by default; on GitHub Pages (static only) it defaults to the
// team's ZimaOS server (public via Tailscale Funnel). Override once with ?api=https://your-server (remembered).
const TEAM_SERVER = 'https://zimaos-1.tail78c82d.ts.net';
const apiParam = new URLSearchParams(location.search).get('api');
if (apiParam !== null) apiParam ? localStorage.setItem('api', apiParam.replace(/\/$/, '')) : localStorage.removeItem('api');
const API = localStorage.getItem('api') || (location.hostname.endsWith('github.io') ? TEAM_SERVER : '');

/* ---------- Language ---------- */
let lang = localStorage.getItem('sap_lang') || ((navigator.language || '').toLowerCase().startsWith('zh') ? 'zh' : 'en');
function t(key, vars = {}) {
  const s = (I18N[lang] && I18N[lang][key]) ?? I18N.en[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));
}
const locale = () => (lang === 'zh' ? 'zh-CN' : 'en-US');
function applyLang() {
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  document.querySelectorAll('[data-i18n]').forEach((e) => (e.textContent = t(e.dataset.i18n)));
  document.querySelectorAll('[data-i18n-html]').forEach((e) => (e.innerHTML = t(e.dataset.i18nHtml)));
  document.querySelectorAll('[data-i18n-ph]').forEach((e) => (e.placeholder = t(e.dataset.i18nPh)));
  document.querySelectorAll('[data-i18n-title]').forEach((e) => { e.title = t(e.dataset.i18nTitle); e.setAttribute('aria-label', e.title); });
  document.querySelectorAll('[data-i18n-aria]').forEach((e) => e.setAttribute('aria-label', t(e.dataset.i18nAria)));
  $('btn-lang').textContent = lang === 'zh' ? 'EN' : '中';
  updatePasswordStrength($('reg-password').value);
  if (data) renderAll();
  requestAnimationFrame(moveNavIndicator);
}

/* ---------- Helpers ---------- */
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const safeUrl = (u) => (/^https:\/\//i.test(u || '') ? u : null);
const num = (g) => (g === null || g === undefined || g === '' || isNaN(Number(g)) ? null : Number(g));
const pctText = (g) => (num(g) !== null ? `${Math.round(num(g) * 10) / 10}%` : g == null ? '—' : String(g));
function letter(g) {
  const n = num(g);
  if (n === null) return g == null || g === '' ? '—' : String(g).slice(0, 3);
  const scale = [[93, 'A'], [90, 'A-'], [87, 'B+'], [83, 'B'], [80, 'B-'], [77, 'C+'], [73, 'C'], [70, 'C-'], [67, 'D+'], [63, 'D'], [60, 'D-']];
  return (scale.find(([min]) => n >= min) || [0, 'E'])[1];
}
// Schoology dates are "YYYY-MM-DD HH:MM:SS" in school local time.
const parseDue = (s) => (s ? new Date(s.replace(' ', 'T')).getTime() : null);
const fmtDue = (ts) => new Date(ts).toLocaleString(locale(), { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const fmtDay = (ts) => new Date(ts).toLocaleDateString(locale(), { month: 'short', day: 'numeric' });
const COLORS = ['#3b67b0', '#2b8a67', '#c2781a', '#6c60b5', '#2a8599', '#c45141', '#8a6a2f', '#4f7d3a', '#a0527a', '#5a6b8c'];

async function call(method, url, body) {
  let res;
  try {
    const headers = {};
    if (body) headers['Content-Type'] = 'application/json';
    const token = localStorage.getItem('token');
    if (token) headers.Authorization = 'Bearer ' + token;
    res = await fetch(API + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new Error(t('err.server'));
  }
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(d.error || `HTTP ${res.status}`), { code: d.code, status: res.status });
  return d;
}

/* ---------- State ---------- */
let data = null; // { user, courses, assignments } shaped for the page
const state = { view: 'overview', layout: localStorage.getItem('sap_layout') || 'grid', statusFilter: 'upcoming', courseFilter: 'all', search: '' };
const doneHere = new Set(JSON.parse(localStorage.getItem('sap_done') || '[]').map(String)); // ticked on this device
const submittedNow = new Set(); // turned in during this visit
const saveDone = () => localStorage.setItem('sap_done', JSON.stringify([...doneHere]));

function shape(raw) {
  const courses = [...raw.courses]
    .sort((a, b) => (b.current - a.current) || a.title.localeCompare(b.title))
    .map((c, i) => {
      const [name, ...rest] = c.title.split(' · ');
      return { ...c, id: String(c.id), name, section: rest.join(' · '), pct: num(c.grade), color: COLORS[i % COLORS.length] };
    });
  const byId = new Map(courses.map((c) => [c.id, c]));
  const assignments = raw.assignments.map((a) => {
    const id = String(a.id);
    const course = byId.get(String(a.sectionId)) || { name: a.course, color: COLORS[0], id: String(a.sectionId) };
    const graded = a.grade !== null && a.grade !== undefined;
    return {
      ...a, id, course, due: parseDue(a.due), url: safeUrl(a.url),
      done: graded || submittedNow.has(id) || doneHere.has(id) || a.status === 'Excused',
      missing: a.status === 'Missing' && !submittedNow.has(id),
    };
  });
  const first = (raw.user.name || '').split(' ')[0];
  const initials = (raw.user.name || '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  return { user: { ...raw.user, first, initials }, courses, assignments, fetchedAt: raw.fetchedAt };
}
const getA = (id) => data.assignments.find((a) => a.id === String(id));
const getC = (id) => data.courses.find((c) => c.id === String(id));

/* ---------- Theme ---------- */
let themeMode = localStorage.getItem('sap_theme_mode') || 'light';
const effTheme = (m) => (m === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : m);
function applyTheme(mode, silent = false) {
  themeMode = mode;
  document.documentElement.setAttribute('data-theme', effTheme(mode));
  localStorage.setItem('sap_theme_mode', mode);
  [...document.querySelectorAll('.theme-opt')].forEach((b, i) => {
    b.classList.toggle('active', b.dataset.themeSet === mode);
    if (b.dataset.themeSet === mode) $('theme-pill').style.transform = `translateX(${i * 30}px)`;
  });
  if (!silent) showToast(t('theme.toast.' + mode));
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => themeMode === 'system' && applyTheme('system', true));

/* ---------- Views ---------- */
function moveNavIndicator() {
  const b = document.querySelector('#main-nav .nav-btn.active');
  const ind = $('nav-indicator');
  if (!b || !ind || !b.offsetWidth) return;
  ind.style.width = b.offsetWidth + 'px';
  ind.style.transform = `translateX(${b.offsetLeft - 4}px)`;
}
function switchView(view) {
  state.view = view;
  document.querySelectorAll('.view-section').forEach((s) => s.classList.add('hidden'));
  const target = $(`view-${view}`);
  target.classList.remove('hidden');
  target.querySelectorAll('.anim-rise').forEach((e) => { e.style.animation = 'none'; void e.offsetHeight; e.style.animation = ''; });
  document.querySelectorAll('#main-nav .nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  requestAnimationFrame(moveNavIndicator);
  if (data) renderAll();
  window.scrollTo({ top: 0 });
}
function setSignedIn(on) {
  for (const id of ['main-nav', 'btn-refresh', 'btn-account']) $(id).classList.toggle('hidden', !on);
  if (!on) {
    data = null;
    switchView('auth');
  } else if (state.view === 'auth') {
    switchView('overview');
  }
}

/* ---------- Rendering ---------- */
function ring(pct, color, label) {
  const r = 24, c = 2 * Math.PI * r;
  const off = c * (1 - Math.max(0, Math.min(100, pct || 0)) / 100);
  return `<div class="ring-wrap"><svg viewBox="0 0 60 60" aria-hidden="true"><circle class="ring-track" cx="30" cy="30" r="${r}"/>
    <circle class="ring-fill" cx="30" cy="30" r="${r}" stroke="${color}" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}"/></svg>
    <span class="ring-center num" style="color:${color};">${esc(label)}</span></div>`;
}
function relTime(a) {
  if (!a.due) return { text: t('r.noDue'), cls: '' };
  const diff = a.due - Date.now();
  const h = Math.round(Math.abs(diff) / HOUR);
  if (diff >= 0) {
    if (h < 1) return { text: t('r.hour'), cls: 'badge-coral' };
    if (h < 24) return { text: t('r.hours', { n: h }), cls: 'badge-coral' };
    const d = Math.floor(h / 24);
    return d === 1 ? { text: t('r.tomorrow'), cls: 'badge-amber' } : { text: t('r.days', { n: d }), cls: '' };
  }
  if (!a.done) return { text: t('r.pastDue'), cls: 'badge-coral' };
  return { text: t('r.ago', { n: Math.max(1, Math.floor(h / 24)) }), cls: 'badge-sage' };
}
const typeName = (ty) => I18N[lang]['m.type.' + ty] ?? I18N.en['m.type.' + ty] ?? String(ty || '');
const scoreText = (a) => (a.maxPoints ? `${a.grade}/${a.maxPoints}` : String(a.grade));
function statusBadge(a) {
  if (a.grade !== null && a.grade !== undefined) return `<span class="badge-soft badge-sage num">${esc(scoreText(a))}</span>`;
  if (a.missing) return `<span class="badge-soft badge-coral">${t('status.Missing')}</span>`;
  if (a.status) return `<span class="badge-soft badge-violet">${esc(t('status.' + a.status))}</span>`;
  if (submittedNow.has(a.id)) return `<span class="badge-soft badge-sage">${t('status.turnedIn')}</span>`;
  const r = relTime(a);
  return `<span class="badge-soft ${r.cls}">${esc(r.text)}</span>`;
}
function taskCard(a) {
  const n = num(a.grade);
  const pct = n !== null && a.maxPoints ? Math.round((n / a.maxPoints) * 100) : null;
  return `<article class="task-card ${a.done ? 'is-done' : ''}" style="--course-color:${a.course.color};" data-task-id="${esc(a.id)}">
    <div class="task-top">
      <button type="button" class="check-circle ${a.done ? 'checked' : ''}" data-toggle-done="${esc(a.id)}" aria-label="${esc(a.done ? t('m.markUndone') : t('m.markDone'))}">
        ${a.done ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>' : ''}
      </button>
      <div class="task-title">${esc(a.title)}</div>
      ${statusBadge(a)}
    </div>
    <div class="task-meta">
      <span><span class="course-dot"></span> ${esc(a.course.name)}</span>
      <span>·</span><span>${esc(typeName(a.type))}</span>
      ${a.due ? `<span>·</span><span class="num">${esc(fmtDue(a.due))}</span>` : ''}
    </div>
    ${pct !== null ? `<div class="score-bar-wrap"><div class="score-bar"><div class="score-bar-fill" style="width:${Math.min(100, pct)}%;"></div></div><span class="score-text num">${pct}%</span></div>` : ''}
  </article>`;
}
function bindTasks(box) {
  box.querySelectorAll('[data-toggle-done]').forEach((b) => b.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleDone(b.dataset.toggleDone);
  }));
  box.querySelectorAll('.task-card').forEach((c) => c.addEventListener('click', () => openAssignment(c.dataset.taskId)));
}
function toggleDone(id) {
  const a = getA(id);
  if (!a) return;
  if (doneHere.has(a.id)) doneHere.delete(a.id); else doneHere.add(a.id);
  saveDone();
  a.done = doneHere.has(a.id) || (a.grade !== null && a.grade !== undefined) || submittedNow.has(a.id) || a.status === 'Excused';
  showToast(doneHere.has(a.id) ? t('tog.done') : t('tog.undone'));
  renderAll();
}

const now = () => Date.now();
const upcomingList = () => data.assignments.filter((a) => a.due && a.due >= now()).sort((x, y) => x.due - y.due);
const recentList = () => data.assignments.filter((a) => a.due && a.due < now() && now() - a.due < 14 * DAY).sort((x, y) => y.due - x.due);
const currentGraded = () => data.courses.filter((c) => c.current && c.pct !== null);

function renderOverview() {
  const up = upcomingList();
  const todo = up.filter((a) => !a.done);
  const soon = todo.filter((a) => a.due - now() <= 48 * HOUR);
  const recent = recentList();
  const missing = recent.filter((a) => a.missing).length;
  const recentDone = recent.filter((a) => a.done).length;
  const recentPct = recent.length ? Math.round((recentDone / recent.length) * 100) : 100;
  const gc = currentGraded();
  const avg = gc.length ? gc.reduce((s, c) => s + c.pct, 0) / gc.length : null;
  const next = todo[0];

  $('greeting-heading').textContent = t('ov.hello', { name: data.user.first || data.user.name || '' });
  $('due-soon-pill').textContent = t('ov.dueSoon', { n: soon.length });
  $('due-soon-pill').className = `badge-soft ${soon.length ? 'badge-coral' : 'badge-sage'}`;
  $('avg-badge').textContent = avg !== null ? t('ov.avg', { v: avg.toFixed(1) + '%' }) : '';
  $('recent-count-pill').textContent = t('ov.items', { n: recent.length });

  $('kpi-grid').innerHTML = `
    <div class="card card-hover kpi-card anim-rise d1">
      <div><div class="kpi-label">${t('k.avg')}</div><div class="kpi-value num">${avg !== null ? avg.toFixed(1) + '%' : '—'}</div>
      <div class="kpi-foot">${t('k.avgFoot', { n: gc.length })}</div></div>
      ${ring(avg ?? 0, 'var(--sage)', avg !== null ? letter(avg) : '—')}
    </div>
    <div class="card card-hover kpi-card anim-rise d2" style="cursor:pointer;" id="kpi-todo">
      <div style="width:100%;"><div class="kpi-label">${t('k.todo')}</div><div class="kpi-value num">${todo.length}</div>
      <div class="kpi-foot">${t('k.todoFoot', { n: soon.length })}</div>
      <div class="seg-bar"><span style="width:${todo.length ? (soon.length / todo.length) * 100 : 0}%;background:var(--coral);"></span><span style="width:${todo.length ? 100 - (soon.length / todo.length) * 100 : 0}%;background:var(--accent);"></span></div></div>
    </div>
    <div class="card card-hover kpi-card anim-rise d3" style="cursor:pointer;" id="kpi-recent">
      <div><div class="kpi-label">${t('k.recent')}</div><div class="kpi-value num">${recentDone}/${recent.length}</div>
      <div class="kpi-foot" style="${missing ? 'color:var(--coral);' : ''}">${missing ? t('k.recentFoot', { n: missing }) : t('k.recentFootOk')}</div></div>
      ${ring(recentPct, missing ? 'var(--coral)' : 'var(--accent)', recentPct + '%')}
    </div>
    <div class="card card-hover kpi-card anim-rise d4" style="cursor:pointer;" id="kpi-next">
      <div style="min-width:0;"><div class="kpi-label">${t('k.next')}</div>
      <div style="font-weight:700;font-size:0.93rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${next ? esc(next.title) : t('k.allDone')}</div>
      <div class="kpi-foot">${next ? `<span class="badge-soft ${relTime(next).cls}">${esc(relTime(next).text)}</span>` : t('k.keepUp')}</div></div>
    </div>`;
  $('kpi-todo').onclick = () => { state.statusFilter = 'upcoming'; switchView('assignments'); };
  $('kpi-recent').onclick = () => { state.statusFilter = missing ? 'missing' : 'recent'; switchView('assignments'); };
  if (next) $('kpi-next').onclick = () => openAssignment(next.id);

  // Next 7 calendar days
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const days = [...Array(7)].map((_, i) => {
    const s = start.getTime() + i * DAY;
    const label = i === 0 ? t('day.today') : i === 1 ? t('day.tomorrow') : new Date(s).toLocaleDateString(locale(), { weekday: 'short' });
    return { label, n: data.assignments.filter((a) => a.due && a.due >= s && a.due < s + DAY && !a.done).length };
  });
  const maxC = Math.max(2, ...days.map((d) => d.n));
  $('weekly-chart').innerHTML = days.map((d, i) => `
    <div class="bar-col ${i === 0 ? 'today' : ''}" data-i="${i}" title="${esc(t('ov.dayTip', { day: d.label, n: d.n }))}">
      <div class="bar-track"><span class="bar-count num">${d.n}</span>
      <div class="bar-fill" style="height:${d.n ? Math.max(22, Math.round((d.n / maxC) * 100)) : 10}%;animation-delay:${i * 0.05}s;"></div></div>
      <span class="bar-day">${esc(d.label)}</span>
    </div>`).join('');
  $('weekly-chart').querySelectorAll('.bar-col').forEach((col) => col.addEventListener('click', () => {
    state.statusFilter = Number(col.dataset.i) <= 1 ? 'soon' : 'upcoming';
    switchView('assignments');
  }));

  $('course-bars').innerHTML = gc.length ? [...gc].sort((a, b) => b.pct - a.pct).map((c) => `
    <div class="h-bar-row" data-course-id="${esc(c.id)}">
      <span class="h-bar-label">${esc(c.name)}</span>
      <div class="h-bar-track"><div class="h-bar-fill" style="width:${Math.min(100, c.pct)}%;background:${c.color};"></div></div>
      <span class="h-bar-val num" style="color:${c.color};">${c.pct.toFixed(1)}%</span>
    </div>`).join('') : `<div class="empty-note">${t('ov.noGrades')}</div>`;
  $('course-bars').querySelectorAll('.h-bar-row').forEach((r) => r.addEventListener('click', () => openCourse(r.dataset.courseId)));

  const upShow = up.filter((a) => !a.done).concat(up.filter((a) => a.done)).slice(0, 6);
  $('overview-upcoming').innerHTML = upShow.length ? upShow.map(taskCard).join('') : `<div class="empty-note">${t('ov.nothingDue')}</div>`;
  $('overview-recent').innerHTML = recent.length ? recent.slice(0, 6).map(taskCard).join('') : `<div class="empty-note">${t('ov.nothingRecent')}</div>`;
  bindTasks($('overview-upcoming'));
  bindTasks($('overview-recent'));
}

const MAX_LIST = 150;
function renderAssignments() {
  const withWork = data.courses.filter((c) => data.assignments.some((a) => a.course.id === c.id));
  const cf = $('course-filters');
  cf.innerHTML = `<button class="chip ${state.courseFilter === 'all' ? 'active' : ''}" data-cfilter="all">${t('as.allCourses')}</button>` +
    withWork.map((c) => `<button class="chip ${state.courseFilter === c.id ? 'active' : ''}" data-cfilter="${esc(c.id)}"><span class="course-dot" style="background:${c.color};margin-right:4px;"></span>${esc(c.name)}</button>`).join('');
  cf.querySelectorAll('[data-cfilter]').forEach((b) => b.addEventListener('click', () => { state.courseFilter = b.dataset.cfilter; renderAssignments(); }));
  document.querySelectorAll('#status-filters .chip').forEach((b) => b.classList.toggle('active', b.dataset.filter === state.statusFilter));
  $('layout-grid').classList.toggle('active', state.layout === 'grid');
  $('layout-compact').classList.toggle('active', state.layout === 'compact');

  const q = state.search.trim().toLowerCase();
  const f = state.statusFilter;
  const soonest = f === 'upcoming' || f === 'soon';
  const list = data.assignments.filter((a) => {
    if (state.courseFilter !== 'all' && a.course.id !== state.courseFilter) return false;
    if (f === 'upcoming' && !(a.due && a.due >= now())) return false;
    if (f === 'soon' && !(a.due && a.due >= now() && a.due - now() <= 48 * HOUR)) return false;
    if (f === 'recent' && !(a.due && a.due < now() && now() - a.due < 14 * DAY)) return false;
    if (f === 'missing' && !a.missing) return false;
    if (f === 'done' && !a.done) return false;
    if (q && !`${a.title} ${a.course.name} ${a.type}`.toLowerCase().includes(q)) return false;
    return true;
  }).sort((x, y) => (soonest ? (x.due - y.due) : ((y.due || 0) - (x.due || 0))));

  const box = $('full-assignment-list');
  box.className = `assignment-list ${state.layout === 'compact' ? 'compact' : ''}`;
  box.innerHTML = list.length
    ? list.slice(0, MAX_LIST).map(taskCard).join('') + (list.length > MAX_LIST ? `<div class="empty-note">${t('as.more', { n: MAX_LIST })}</div>` : '')
    : `<div class="empty-note">${t('as.none')}</div>`;
  bindTasks(box);
}

function renderCourses() {
  $('courses-summary-pill').textContent = t('co.count', { n: data.courses.filter((c) => c.current).length });
  $('courses-grid').innerHTML = data.courses.map((c, i) => {
    const todo = data.assignments.filter((a) => a.course.id === c.id && a.due && a.due >= now() && !a.done).length;
    const graded = (c.gradebook || []).reduce((s, p) => s + p.items.filter((x) => x.grade !== null).length, 0);
    const col = c.color;
    return `<article class="course-card anim-rise" style="--course-color:${col};animation-delay:${i * 0.04}s;cursor:pointer;" data-course-card="${esc(c.id)}">
      <div class="course-head">
        <div style="min-width:0;"><h3 class="course-name">${esc(c.name)}</h3><div class="course-code">${esc(c.section || '')}${!c.current ? ` · ${t('co.past')}` : ''}</div></div>
        ${ring(c.pct ?? 0, col, letter(c.grade))}
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:0.75rem;">
        <span class="num" style="font-size:1.35rem;font-weight:760;color:${col};">${esc(pctText(c.grade))}</span>
        <span class="badge-soft" style="background:color-mix(in srgb, ${col} 12%, transparent);color:${col};">${t('co.todo', { n: todo })}</span>
      </div>
      <div class="course-foot"><span>${t('co.graded', { n: graded })}</span>${c.error ? `<span style="color:var(--coral);">!</span>` : ''}</div>
    </article>`;
  }).join('') || `<div class="empty-note">${t('ov.noGrades')}</div>`;
  document.querySelectorAll('[data-course-card]').forEach((card) => card.addEventListener('click', () => openCourse(card.dataset.courseCard)));
}

function renderAccount() {
  const u = localStorage.getItem('username') || '';
  const sgy = u.startsWith('schoology:');
  $('acct-avatar').textContent = data.user.initials;
  $('acct-name').textContent = data.user.name || '';
  $('acct-user').textContent = sgy ? t('ac.sgyUser') : u;
  $('btn-disconnect').classList.toggle('hidden', sgy);
}

function renderAll() {
  if (!data) return;
  $('user-display').textContent = data.user.name || '';
  $('user-avatar').textContent = data.user.initials;
  if (data.fetchedAt) $('sync-status').textContent = t('ov.updated', { time: new Date(data.fetchedAt).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' }) });
  renderOverview();
  renderAssignments();
  renderCourses();
  renderAccount();
}

/* ---------- Modals ---------- */
const openModal = (id) => $(id).classList.remove('hidden');
const closeModal = (id) => $(id).classList.add('hidden');

function openAssignment(id) {
  const a = getA(id);
  if (!a) return;
  const c = a.course;
  const n = num(a.grade);
  const pct = n !== null && a.maxPoints ? Math.round((n / a.maxPoints) * 100) : null;
  const graded = a.grade !== null && a.grade !== undefined;
  const r = relTime(a);
  const canMark = !graded && a.status !== 'Excused' && !submittedNow.has(a.id);
  $('modal-detail-body').innerHTML = `
    <div class="modal-head">
      <div>
        <span class="badge-soft" style="background:color-mix(in srgb, ${c.color} 14%, transparent);color:${c.color};margin-bottom:0.45rem;">${esc(c.name)} · ${esc(typeName(a.type))}</span>
        <h2>${esc(a.title)}</h2>
      </div>
      <button class="modal-close" id="detail-close-x" aria-label="${t('close')}">✕</button>
    </div>
    <div style="display:flex;align-items:center;gap:1rem;padding:0.85rem 1rem;border-radius:var(--radius-md);background:var(--surface-elevated);border:1px solid var(--border);margin-bottom:1rem;">
      ${pct !== null ? ring(pct, c.color, pct + '%') : ring(a.done ? 100 : 30, a.done ? 'var(--sage)' : a.missing ? 'var(--coral)' : c.color, a.done ? t('m.doneLabel') : t('m.todoLabel'))}
      <div>
        <div style="font-weight:700;font-size:0.95rem;">${graded ? esc(a.maxPoints ? t('m.score', { g: a.grade, max: a.maxPoints }) : t('m.scoreNoMax', { g: a.grade })) : a.maxPoints ? t('m.max', { max: a.maxPoints }) : t('m.notGraded')}</div>
        <div style="font-size:0.82rem;color:var(--text-muted);margin-top:0.2rem;">
          ${a.due ? esc(t('m.due', { when: fmtDue(a.due) })) + ' · ' : ''}${statusBadge(a)}
        </div>
      </div>
    </div>
    ${a.description ? `<p class="desc">${esc(a.description)}</p>` : ''}
    <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:0.5rem;">
      ${canMark ? `<button class="btn ${a.done ? 'btn-ghost' : 'btn-primary'}" id="detail-toggle-done">${a.done ? t('m.markUndone') : t('m.markDone')}</button>` : '<span></span>'}
      ${a.url ? `<a href="${esc(a.url)}" target="_blank" rel="noopener" class="btn btn-ghost">${t('m.open')}</a>` : ''}
    </div>
    ${a.canSubmit ? `
    <div class="turnin-box">
      <div class="section-label" style="margin-top:0;">${t('ti.title')}${submittedNow.has(a.id) ? ` · <span style="color:var(--sage);">${t('ti.again')}</span>` : ''}</div>
      <div class="field"><label class="field-label" for="ti-files">${t('ti.files')}</label><input id="ti-files" type="file" multiple></div>
      <div class="field"><label class="field-label" for="ti-text">${t('ti.text')}</label><textarea class="input" id="ti-text"></textarea></div>
      <p class="hint">${t('ti.note')}</p>
      <button type="button" class="btn btn-primary" id="ti-send">${t('ti.send')}</button>
      <p class="form-msg" id="ti-msg"></p>
    </div>` : ''}`;
  openModal('modal-detail');
  $('detail-close-x').onclick = () => closeModal('modal-detail');
  if (canMark) $('detail-toggle-done').onclick = () => { toggleDone(a.id); openAssignment(a.id); };
  if (a.canSubmit) $('ti-send').onclick = () => turnIn(a);
}

async function uploadOne(file) {
  let res;
  try {
    res = await fetch(API + '/api/me/upload', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + localStorage.getItem('token'), 'Content-Type': file.type || 'application/octet-stream', 'X-Filename': encodeURIComponent(file.name) },
      body: file,
    });
  } catch {
    throw new Error(t('err.server'));
  }
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d.error || `Upload failed (HTTP ${res.status})`);
  return d.id;
}

async function turnIn(a) {
  const msg = $('ti-msg');
  const files = [...$('ti-files').files];
  const text = $('ti-text').value;
  msg.className = 'form-msg';
  if (!files.length && !text.trim()) return (msg.textContent = t('ti.pick'));
  const big = files.find((f) => f.size > 25 * 1024 * 1024);
  if (big) return (msg.textContent = t('ti.big', { name: big.name }));
  if (!confirm(t('ti.confirm', { title: a.title }))) return;
  $('ti-send').disabled = true;
  try {
    const fileIds = [];
    for (const [i, f] of files.entries()) {
      msg.textContent = t('ti.uploading', { i: i + 1, n: files.length, name: f.name });
      fileIds.push(await uploadOne(f));
    }
    msg.textContent = t('ti.sending');
    const r = await call('POST', '/api/me/submit', { sectionId: a.sectionId, assignmentId: a.id, fileIds, text: fileIds.length ? undefined : text });
    submittedNow.add(a.id);
    a.done = true;
    msg.className = 'form-msg ok';
    msg.textContent = r.late ? t('ti.late') : t('ti.ok');
    renderAll();
    load(true, true);
  } catch (e) {
    msg.textContent = e.message;
    $('ti-send').disabled = false;
  }
}

function openCourse(id) {
  const c = getC(id);
  if (!c) return;
  const periods = c.gradebook || [];
  const trend = periods.map((p) => num(p.grade)).filter((v) => v !== null).reverse(); // oldest first
  let spark = '';
  if (trend.length >= 2) {
    const lo = Math.min(...trend) - 3, hi = Math.max(...trend) + 3;
    const step = 288 / (trend.length - 1);
    const xy = trend.map((v, i) => [16 + i * step, 72 - ((v - lo) / (hi - lo || 1)) * 60]);
    spark = `<div style="padding:0.9rem 1rem;border-radius:var(--radius-md);background:var(--surface-elevated);border:1px solid var(--border);margin-bottom:1rem;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.5rem;">
        <span style="font-size:0.82rem;font-weight:600;color:var(--text-muted);">${t('co.trend')}</span>
        <strong class="num" style="color:${c.color};font-size:1.05rem;">${esc(pctText(c.grade))} (${esc(letter(c.grade))})</strong>
      </div>
      <svg viewBox="0 0 320 84" style="width:100%;height:84px;overflow:visible;">
        <polyline fill="none" stroke="${c.color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" points="${xy.map((p) => p.join(',')).join(' ')}"/>
        ${xy.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4.5" fill="var(--surface)" stroke="${c.color}" stroke-width="2.5"/>`).join('')}
      </svg></div>`;
  }
  const upcoming = data.assignments.filter((a) => a.course.id === c.id && a.due && a.due >= now()).sort((x, y) => x.due - y.due);
  const gb = periods.length ? periods.map((p) => `
    <div class="gb-period">
      <div class="gb-period-head"><span>${esc(p.title)}</span><span class="num" style="color:${c.color};">${esc(pctText(p.grade))}</span></div>
      ${p.categories.length ? `<div class="gb-cats">${p.categories.map((k) => `<span class="chip">${esc(k.title)}: ${esc(pctText(k.grade))}</span>`).join('')}</div>` : ''}
      ${p.items.length ? p.items.map((i) => {
        const url = safeUrl(i.url);
        const pts = i.grade === null ? '' : i.max ? `${i.grade}/${i.max}` : String(i.grade);
        return `<div class="gb-item">
          <span>${url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(i.title)}</a>` : esc(i.title)}</span>
          <span>${i.status ? `<span class="badge-soft ${i.status === 'Missing' ? 'badge-coral' : 'badge-violet'}">${esc(t('status.' + i.status))}</span> ` : ''}${pts ? `<span class="badge-soft badge-sage num">${esc(pts)}</span>` : ''}</span>
          <span class="gb-meta">${esc([i.category, i.when && fmtDay(i.when)].filter(Boolean).join(' · '))}</span>
          ${i.comment ? `<span class="gb-comment">“${esc(i.comment)}”</span>` : ''}
        </div>`;
      }).join('') : `<div class="hint">${t('co.noItems')}</div>`}
    </div>`).join('') : `<p class="hint">${t('co.noGradebook')}</p>`;

  $('modal-detail-body').innerHTML = `
    <div class="modal-head">
      <div>
        <span class="badge-soft" style="background:color-mix(in srgb, ${c.color} 14%, transparent);color:${c.color};margin-bottom:0.4rem;">${esc(c.section || c.name)}${!c.current ? ' · ' + t('co.past') : ''}</span>
        <h2>${esc(c.name)}</h2>
      </div>
      <button class="modal-close" id="detail-close-x" aria-label="${t('close')}">✕</button>
    </div>
    ${c.error ? `<p class="banner">${t('co.loadErr')}</p>` : ''}
    ${spark}
    ${upcoming.length ? `<div class="section-label">${t('co.upcoming')}</div><div class="assignment-list compact" id="course-upcoming">${upcoming.slice(0, 5).map(taskCard).join('')}</div>` : ''}
    <div class="section-label">${t('co.grades')}</div>
    ${gb}`;
  openModal('modal-detail');
  $('detail-close-x').onclick = () => closeModal('modal-detail');
  if (upcoming.length) bindTasks($('course-upcoming'));
}

/* ---------- Toast ---------- */
let toastTimer = null;
function showToast(msg) {
  document.querySelectorAll('.toast').forEach((x) => x.remove());
  const e = document.createElement('div');
  e.className = 'toast';
  e.textContent = msg;
  document.body.appendChild(e);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    Object.assign(e.style, { opacity: '0', transform: 'translate(-50%, 10px)', transition: 'all 0.25s ease' });
    setTimeout(() => e.remove(), 260);
  }, 2200);
}

/* ---------- Sign-in forms ---------- */
function setOnboardStep(step) {
  document.querySelectorAll('#onboard-stepper .step-tab').forEach((b) => {
    const s = Number(b.dataset.step);
    b.classList.toggle('active', s === step);
    b.classList.toggle('done', s < step);
  });
  document.querySelectorAll('.step-panel').forEach((p) => p.classList.toggle('hidden', Number(p.dataset.stepPanel) !== step));
}
function updatePasswordStrength(pw) {
  let score = 0;
  if (pw.length >= 8) score++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++;
  if (/\d/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;
  const colors = ['var(--coral)', 'var(--amber)', 'var(--accent)', 'var(--sage)'];
  const col = colors[Math.max(0, score - 1)];
  $('pw-strength-label').textContent = t('pw.' + (pw ? Math.max(1, score) : 0));
  $('pw-strength-label').style.color = pw ? col : 'var(--text-muted)';
  [...$('pw-strength-meter').children].forEach((bar, i) => (bar.style.background = i < score ? col : 'var(--surface-subtle)'));
}

function signedIn(r) {
  localStorage.setItem('token', r.token);
  localStorage.setItem('username', r.username);
  load();
}

// Signed in = this device has a session token. Only the server saying the session is over
// (signed_out) brings the sign-in screen back; other errors keep the dashboard with a message.
let loading = false;
async function load(refresh = false, quiet = false) {
  if (loading) return;
  loading = true;
  setSignedIn(true);
  $('btn-refresh').classList.add('spinning');
  if (!quiet) $('sync-status').textContent = t('ov.loading');
  try {
    const raw = await call('GET', `/api/me/summary${refresh ? '?refresh=1' : ''}`);
    if (raw.user?.name) localStorage.setItem('name', raw.user.name);
    data = shape(raw);
    $('dash-error').classList.add('hidden');
    renderAll();
  } catch (e) {
    if (e.code === 'signed_out') {
      localStorage.removeItem('token');
      setSignedIn(false);
      $('login-msg').textContent = t('au.ended');
    } else {
      $('dash-error').textContent = t('err.retry', { msg: e.message });
      $('dash-error').classList.remove('hidden');
      $('sync-status').textContent = '';
    }
  } finally {
    loading = false;
    $('btn-refresh').classList.remove('spinning');
  }
}

$('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = $('login-msg');
  msg.className = 'form-msg';
  msg.textContent = t('au.signingIn');
  try {
    const r = await call('POST', '/api/login', { username: $('login-username').value, password: $('login-password').value });
    $('login-password').value = '';
    msg.textContent = '';
    signedIn(r);
  } catch (err) {
    msg.textContent = err.message;
    if (err.code === 'no_password' || err.code === 'no_keys') {
      $('reg-username').value = $('login-username').value;
      setOnboardStep(1);
    }
  }
});

$('register-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = $('reg-msg');
  msg.className = 'form-msg';
  if (!$('reg-key').value.trim() || !$('reg-secret').value.trim()) { setOnboardStep(2); return (msg.textContent = t('st.needKey')); }
  if ($('reg-password').value.length < 8) return (msg.textContent = t('st.short'));
  if ($('reg-password').value !== $('reg-password2').value) return (msg.textContent = t('st.mismatch'));
  msg.textContent = t('st.checking');
  try {
    const r = await call('POST', '/api/users', { username: $('reg-username').value, key: $('reg-key').value.trim(), secret: $('reg-secret').value.trim(), password: $('reg-password').value });
    for (const id of ['reg-key', 'reg-secret', 'reg-password', 'reg-password2']) $(id).value = '';
    updatePasswordStrength('');
    setOnboardStep(1);
    msg.textContent = '';
    signedIn(r);
  } catch (err) {
    msg.textContent = err.message;
  }
});

$('disconnect-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await call('DELETE', '/api/me', { password: $('disc-password').value });
    $('disc-password').value = '';
    closeModal('modal-disconnect');
    localStorage.removeItem('token');
    localStorage.removeItem('username');
    localStorage.removeItem('name');
    setSignedIn(false);
    $('login-msg').className = 'form-msg ok';
    $('login-msg').textContent = t('au.disconnected');
  } catch (err) {
    $('disc-msg').textContent = err.message;
  }
});

$('btn-logout').onclick = async () => {
  await call('POST', '/api/logout').catch(() => {});
  localStorage.removeItem('token');
  localStorage.removeItem('name');
  setSignedIn(false);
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

/* ---------- Wiring ---------- */
document.querySelectorAll('.theme-opt').forEach((b) => b.addEventListener('click', () => applyTheme(b.dataset.themeSet)));
$('btn-lang').onclick = () => { lang = lang === 'zh' ? 'en' : 'zh'; localStorage.setItem('sap_lang', lang); applyLang(); };
document.querySelectorAll('#main-nav .nav-btn').forEach((b) => b.addEventListener('click', () => switchView(b.dataset.view)));
$('brand-home').addEventListener('click', (e) => { e.preventDefault(); if (localStorage.getItem('token')) switchView('overview'); });
$('btn-go-assignments').onclick = () => { state.statusFilter = 'upcoming'; switchView('assignments'); };
$('btn-see-all-upcoming').onclick = () => { state.statusFilter = 'upcoming'; switchView('assignments'); };
$('btn-account').onclick = () => switchView('account');
$('btn-open-schoology-top').onclick = () => window.open(SCHOOLOGY_HOME, '_blank', 'noopener');
$('btn-open-schoology-acct').onclick = () => window.open(SCHOOLOGY_HOME, '_blank', 'noopener');
$('open-schoology-btn').onclick = () => { window.open(SCHOOLOGY_API_PAGE, '_blank', 'noopener'); setOnboardStep(2); };
$('btn-refresh').onclick = () => load(true);
$('btn-help').onclick = () => openModal('modal-guide');
$('btn-disconnect').onclick = () => { $('disc-msg').textContent = ''; openModal('modal-disconnect'); };
document.querySelectorAll('[data-close-modal]').forEach((b) => b.addEventListener('click', () => closeModal(b.dataset.closeModal)));
document.querySelectorAll('.modal-overlay').forEach((ov) => ov.addEventListener('click', (e) => { if (e.target === ov) ov.classList.add('hidden'); }));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') document.querySelectorAll('.modal-overlay').forEach((ov) => ov.classList.add('hidden')); });
document.querySelectorAll('#status-filters .chip').forEach((b) => b.addEventListener('click', () => { state.statusFilter = b.dataset.filter; renderAssignments(); }));
$('assignment-search').addEventListener('input', (e) => { state.search = e.target.value; renderAssignments(); });
for (const [id, layout] of [['layout-grid', 'grid'], ['layout-compact', 'compact']]) {
  $(id).onclick = () => { state.layout = layout; localStorage.setItem('sap_layout', layout); renderAssignments(); };
}
document.querySelectorAll('[data-toggle-pw]').forEach((b) => b.addEventListener('click', () => {
  const inp = $(b.dataset.togglePw);
  inp.type = inp.type === 'password' ? 'text' : 'password';
}));
document.querySelectorAll('#onboard-stepper .step-tab').forEach((b) => b.addEventListener('click', () => setOnboardStep(Number(b.dataset.step))));
document.querySelectorAll('[data-next-step]').forEach((b) => b.addEventListener('click', () => setOnboardStep(Number(b.dataset.nextStep))));
$('reg-password').addEventListener('input', (e) => updatePasswordStrength(e.target.value));
window.addEventListener('resize', moveNavIndicator);

function init() {
  applyTheme(themeMode, true);
  applyLang();
  takeSignInFromHash();
  call('GET', '/api/config').then((c) => { if (c.schoologySignIn) $('sgy-card').classList.remove('hidden'); }).catch(() => {});
  const u = localStorage.getItem('username') || '';
  if (!u.startsWith('schoology:')) $('login-username').value = u;
  if (localStorage.getItem('token')) {
    const name = localStorage.getItem('name') || '';
    $('greeting-heading').textContent = t('ov.hello', { name: name.split(' ')[0] });
    $('user-display').textContent = name;
    switchView('overview');
    load();
  } else {
    setSignedIn(false);
  }
}
init();
