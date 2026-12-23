const $ = (id) => document.getElementById(id);
const SCHOOLOGY_API_PAGE = 'https://troyschools.schoology.com/api';
const SCHOOLOGY_HOME = 'https://troyschools.schoology.com/home';
const HOUR = 3600000;
const DAY = 86400000;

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
  renderVersion();
  updatePasswordStrength($('reg-password').value);
  renderSwatches();
  if (data) {
    data = shape(data.raw,data.snapshot);
    renderAll();
  }
  requestAnimationFrame(moveNavIndicator);
}

/* ---------- Helpers ---------- */
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const safeUrl = (u) => (/^https:\/\//i.test(u || '') ? u : null);
const num = g => (typeof g === 'number' || typeof g === 'string' && g.trim()) && Number.isFinite(Number(g))
  ? Number(g) : null;
const pctText = (g) => (num(g) !== null ? `${Math.round(num(g) * 10) / 10}%` : g == null ? '—' : String(g));
const zone = 'America/Detroit';
const calendar = new Intl.DateTimeFormat('sv-SE', { timeZone: zone, dateStyle: 'short' });
// UTC midnight here is a calendar index, not the instant of Detroit midnight.
const schoolDay = ts => Date.parse(calendar.format(ts) + 'T00:00:00Z');
const fmtDue = (ts) => new Date(ts).toLocaleString(locale(), { timeZone: zone, timeZoneName: "short", weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const fmtDay = (ts) => new Date(ts).toLocaleDateString(locale(), { timeZone: zone, month: 'short', day: 'numeric' });
const COLORS = ['#2f6690', '#3a7d44', '#b5651d', '#7a6c5d', '#2a7f86', '#b23a48', '#8a6a2f', '#4f6d7a', '#9c6644', '#5b7553'];

/* ---------- State ---------- */
let data = null; // { user, courses, assignments } shaped for the page
const state = { view: 'overview', layout: localStorage.getItem('sap_layout') || 'grid', statusFilter: 'upcoming', courseFilter: 'all', search: '' };
function setProgress(a) {
  a.missing = a.status === 'Missing';
  a.blocked = a.missing || a.status === 'Incomplete';
  a.confirmed = a.submission === 'confirmed';
  a.fixed = a.blocked || a.status === 'Excused' || a.confirmed || a.grade != null;
  a.done = !a.blocked && (a.fixed || a.completed === true);
  return a;
}

function shape(raw, snapshot = null) {
  const model = Academic.merge(raw, snapshot);
  // Course keys include the authenticated provider, user and section. The
  // calculator reconciles changes by period and assignment inside that scope.
  const sameAccount=raw.user.uid && data?.user?.uid === raw.user.uid && data.raw.provider === raw.provider;
  // Hold only opaque draft owners across an interrupted section list.
  const previous=sameAccount ? data.gradeOwners : null;
  const gradeOwners=new Map(raw.partial || !(raw.sync?.completeness?.grades ?? raw.sync?.complete)
    ? previous : null);
  const allCourses = model.courses
    .sort((a,b) => ((a.order ?? 0) - (b.order ?? 0)) ||
      (Number(b.current ?? true) - Number(a.current ?? true)) || a.title.localeCompare(b.title))
    .map((c,i) => {
      const [name,...rest] = c.manual || c.overrides.title ? [c.title] : c.title.split(' · ');
      const gradeOwner=previous?.get(c.key) ?? {};
      gradeOwners.set(c.key,gradeOwner);
      const unavailable=!!(raw.partial || c.loading || c.error || !(raw.sync?.completeness?.grades ?? raw.sync?.complete));
      const labPeriods=(c.gradebook || []).map(p=>({...p,live:true,
        issues:[...(p.issues || []),...(unavailable || c.mergedFrom?['partial']:[])]}));
      if(labPeriods.length || !unavailable) globalThis.GradeLab?.sync(gradeOwner,labPeriods);
      return { ...c, gradeOwner, unavailable, labPeriods, current:c.current ?? true, id:String(c.id), name, section:rest.join(' · '),
        pct:num(c.grade), color:c.color || COLORS[i % COLORS.length] };
    });
  const byKey = new Map(allCourses.map(c => [c.key,c]));
  const allAssignments = model.assignments.map(a => {
    const id = a.manual ? a.key : a.sectionId + ':' + a.id;
    const course = byKey.get(a.courseKey) || {
      name:!a.courseKey ? t('w.none') : (a.courseKey === a.original?.courseKey && a.course) || t('w.missing'),
      color:COLORS[0], id:'',
    };
    const due = Academic.cutoff(a.dueAt);
    return setProgress({ ...a, sourceId:a.id, id, course, due, day:due == null ? null : schoolDay(due), url:safeUrl(a.url) });
  });
  const courses = allCourses.filter(c => !c.archived);
  const assignments = allAssignments.filter(a => !a.archived);
  const first = (raw.user.name || '').split(' ')[0];
  const initials = (raw.user.name || '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  // Older servers only report overall completeness. Fail closed for an unknown partial result.
  const complete = raw.sync?.complete === true;
  const coverage = raw.sync?.completeness ?? { grades: complete, assignments: complete, deadlines: complete, submissions: complete };
  return { raw, snapshot, gradeOwners, allCourses, allAssignments, events:model.events, preferences:model.preferences,
    complete, coverage, errors: raw.sync?.errors || [], user: { ...raw.user, first, initials }, courses, assignments, fetchedAt: raw.fetchedAt };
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

/* ---------- Theme color (accent) ---------- */
const ACCENTS = ['#2f6690', '#2f7a4d', '#a33a3a', '#b5651d', '#2a7480', '#4a4a4a', '#7a5c3e', '#a3476b'];
const DEFAULT_ACCENT = ACCENTS[0];
function applyAccent(hex, save = false) {
  if (!/^#[0-9a-f]{6}$/i.test(hex || '')) hex = DEFAULT_ACCENT;
  document.documentElement.style.setProperty('--accent-base', hex);
  if (save) { localStorage.setItem('sap_accent', hex); showToast(t('tc.saved')); }
  renderSwatches();
}
function renderSwatches() {
  const box = $('swatches');
  if (!box) return;
  const cur = (localStorage.getItem('sap_accent') || DEFAULT_ACCENT).toLowerCase();
  box.innerHTML = ACCENTS.map((c) => `<button type="button" class="swatch ${c === cur ? 'active' : ''}" style="background:${c};" data-accent="${c}" aria-label="${c}"></button>`).join('') +
    `<label class="swatch-custom">${t('tc.custom')} <input type="color" id="accent-custom" value="${esc(cur)}"></label>`;
  box.querySelectorAll('[data-accent]').forEach((b) => (b.onclick = () => applyAccent(b.dataset.accent, true)));
  const pick = $('accent-custom');
  pick.oninput = () => document.documentElement.style.setProperty('--accent-base', pick.value);
  pick.onchange = () => applyAccent(pick.value, true);
}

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
  const tab = view === 'course' ? 'courses' : view; // a course page lives under the Courses tab
  document.querySelectorAll('#main-nav .nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === tab));
  requestAnimationFrame(moveNavIndicator);
  if (data) renderAll();
  if (data && view === 'course') renderCourse();
  if (data && view === 'account') loadResources();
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
  if (a.due == null) return { text: t(a.invalidDue ? 'invalidDue' : 'r.noDue'), cls: '' };
  if (typeof a.dueAt === 'string' && a.due >= now()) return {text:a.dueAt,cls:''};
  const diff = a.due - Date.now();
  const h = Math.floor(Math.abs(diff) / HOUR);
  if (diff >= 0) {
    if (h < 1) return { text: t('r.hour'), cls: 'badge-coral' };
    if (diff < 24 * HOUR) return { text: t('r.hours', { n: h }), cls: 'badge-coral' };
    const d = (schoolDay(a.due) - schoolDay(Date.now())) / DAY;
    if (!d) return { text: Workspace.date(a.dueAt), cls: 'badge-amber' };
    return d === 1 ? { text: t('r.tomorrow'), cls: 'badge-amber' } : { text: t('r.days', { n: d }), cls: '' };
  }
  // No online turn-in (in-class test/worksheet) and not marked Missing: just waiting for a grade.
  if (!a.done && a.hasDropbox === false && !a.missing) return { text: t('m.notGraded'), cls: '' };
  if (!a.done) return { text: t('r.pastDue'), cls: 'badge-coral' };
  return { text: t('r.ago', { n: Math.max(1, Math.floor(h / 24)) }), cls: 'badge-sage' };
}
const typeName = (ty) => I18N[lang]['m.type.' + ty] ?? I18N.en['m.type.' + ty] ?? (['exam','project','task'].includes(ty) ? t('w.'+ty) : String(ty || ''));
const scoreText = (a) => (a.maxPoints ? `${a.grade}/${a.maxPoints}` : String(a.grade));
function statusBadge(a) {
  const score = a.grade == null ? '' : '<span class="badge-soft num">' + esc(scoreText(a)) + '</span>';
  const confirmed = a.confirmed ? '<span class="badge-soft badge-sage">' + t('status.turnedIn') + '</span>' : '';
  const status = a.status ? '<span class="badge-soft badge-coral">' + esc(t('status.' + a.status)) + '</span>' : '';
  const invalid = a.invalidDue ? '<span class="badge-soft badge-coral">' + t('invalidDue') + '</span>' : '';
  const locked = a.hasDropbox && !a.canSubmit ? '<span class="badge-soft">' + t('locked') + '</span>' : '';
  if (score || status || confirmed || invalid) return score + status + confirmed + invalid + locked;
  const r = relTime(a);
  return `<span class="badge-soft ${r.cls}">${esc(r.text)}</span>` + locked;
}
function taskCard(a,tools=false) {
  const n = num(a.grade);
  const pct = n !== null && a.maxPoints ? Math.round((n / a.maxPoints) * 100) : null;
  return `<article class="task-card ${a.done ? 'is-done' : ''}" style="--course-color:${a.course.color};" data-task-id="${esc(a.id)}">
    <div class="task-top">
      <button type="button" class="check-circle ${a.done ? 'checked' : ''}" ${a.fixed || !data.snapshot ? 'disabled' : ''} data-toggle-done="${esc(a.id)}" aria-label="${esc(a.done ? t('m.markUndone') : t('m.markDone'))}">
        ${a.done ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>' : ''}
      </button>
      <button class="task-title" type="button">${esc(a.title)}</button>
      ${statusBadge(a)}
    </div>
    <div class="task-meta">
      <span><span class="course-dot"></span> ${esc(a.course.name)}</span>
      <span>·</span><span>${esc(typeName(a.type))}</span>
      ${a.due != null ? `<span>·</span><span class="num">${esc(Workspace.date(a.dueAt))}</span>` : ''}
      ${a.manual ? esc(t('w.personal')) : ''}
      ${a.conflict ? Workspace.warning(a) : ''}
      ${linksOf(a).length ? `<span>·</span><span class="doc-count">📄 ${linksOf(a).length}</span>` : ''}
    </div>
    ${tools===true ? AssignmentTools.card(a) : ''}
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
  if (!a || a.fixed) return;
  return Workspace.mark(a);
}

const now = () => Date.now();
const upcomingList = () => data.assignments.filter((a) => a.due != null && a.due >= now()).sort((x, y) => x.due - y.due);
const recentList = () => data.assignments.filter((a) => a.due != null && a.due < now() && now() - a.due < 14 * DAY).sort((x, y) => y.due - x.due);
const currentGraded = () => data.courses.filter((c) => c.current && c.pct !== null);

function renderOverview() {
  const up = upcomingList();
  const todo = data.assignments.filter(a => !a.done);
  const soon = todo.filter((a) => a.due >= now() && a.due - now() <= 48 * HOUR);
  const recent = recentList();
  const missing = recent.filter((a) => a.missing).length;
  const recentDone = recent.filter((a) => a.done).length;
  const { grades, assignments, deadlines, submissions } = data.coverage;
  const scheduleKnown = assignments && deadlines;
  // Only failed checks that could change an item's completion affect this window.
  const checksLocated = submissions || data.assignments.some(a => a.submissionCheckFailed);
  const progressKnown = a => !a.gradeUnknown &&
    (!a.submissionCheckFailed || a.done || a.blocked || a.submissionChecked);
  const recentKnown = scheduleKnown && checksLocated && recent.every(progressKnown);
  const caughtUp = scheduleKnown && checksLocated && !todo.length && data.assignments.every(progressKnown);
  const recentPct = recentKnown && recent.length ? Math.round((recentDone / recent.length) * 100) : null;
  const gc = currentGraded();
  const avg = grades && gc.length ? gc.reduce((s, c) => s + c.pct, 0) / gc.length : null;
  const next = up.find(a => !a.done);

  $('greeting-heading').textContent = t('ov.hello', { name: data.user.first || data.user.name || '' });
  $('due-soon-pill').textContent = t('ov.dueSoon', { n: soon.length });
  $('due-soon-pill').className = `badge-soft ${soon.length ? 'badge-coral' : 'badge-sage'}`;
  $('avg-badge').textContent = avg !== null ? t('ov.avg', { v: avg.toFixed(1) + '%' }) : '';
  $('recent-count-pill').textContent = t('ov.items', { n: recent.length });

  $('kpi-grid').innerHTML = `
    <div class="card card-hover kpi-card anim-rise d1">
      <div><div class="kpi-label">${t('k.avg')}</div><div class="kpi-value num">${avg !== null ? avg.toFixed(1) + '%' : '—'}</div>
      <div class="kpi-foot">${t('k.avgFoot', { n: gc.length })}</div></div>
      ${ring(avg ?? 0, 'var(--sage)', avg !== null ? pctText(avg) : '—')}
    </div>
    <div class="card card-hover kpi-card anim-rise d2" style="cursor:pointer;" id="kpi-todo">
      <div style="width:100%;"><div class="kpi-label">${t('k.todo')}</div><div class="kpi-value num">${todo.length}</div>
      <div class="kpi-foot">${t('k.todoFoot', { n: soon.length })}</div>
      <div class="seg-bar"><span style="width:${todo.length ? (soon.length / todo.length) * 100 : 0}%;background:var(--coral);"></span><span style="width:${todo.length ? 100 - (soon.length / todo.length) * 100 : 0}%;background:var(--accent);"></span></div></div>
    </div>
    <div class="card card-hover kpi-card anim-rise d3" style="cursor:pointer;" id="kpi-recent">
      <div><div class="kpi-label">${t('k.recent')}</div><div class="kpi-value num">${recentKnown ? recentDone + '/' + recent.length : '—'}</div>
      <div class="kpi-foot" style="${missing ? 'color:var(--coral);' : ''}">${missing ? t('k.recentFoot', { n: missing }) : (recentKnown ? t('k.recentFootOk') : '—')}</div></div>
      ${ring(recentPct, missing ? 'var(--coral)' : 'var(--accent)', recentPct !== null ? recentPct + '%' : '—')}
    </div>
    <div class="card card-hover kpi-card anim-rise d4" style="cursor:pointer;" id="kpi-next">
      <div style="min-width:0;"><div class="kpi-label">${t('k.next')}</div>
      <div style="font-weight:700;font-size:0.93rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${next ? esc(next.title) : (!caughtUp ? '—' : t('k.allDone'))}</div>
      <div class="kpi-foot">${next ? `<span class="badge-soft ${relTime(next).cls}">${esc(relTime(next).text)}</span>` : (!caughtUp ? '' : t('k.keepUp'))}</div></div>
    </div>`;
  $('kpi-todo').onclick = () => showTasks('todo');
  $('kpi-recent').onclick = () => showTasks('recent');
  if (next) $('kpi-next').onclick = () => openAssignment(next.id);

  // Next 7 calendar days
  const start = schoolDay(now());
  const days = [...Array(7)].map((_, i) => {
    const s = start + i * DAY;
    const label = i === 0 ? t('day.today') : i === 1 ? t('day.tomorrow') : new Date(s).toLocaleDateString(locale(), { timeZone: 'UTC', weekday: 'short' });
    return { day: s, label, n: data.assignments.filter((a) => a.due != null && a.day === s && !a.done).length };
  });
  const maxC = Math.max(2, ...days.map((d) => d.n));
  $('weekly-chart').innerHTML = days.map((d, i) => `
    <div class="bar-col ${i === 0 ? 'today' : ''}" data-i="${i}" title="${esc(t('ov.dayTip', { day: d.label, n: d.n }))}">
      <div class="bar-track"><span class="bar-count num">${d.n}</span>
      <div class="bar-fill" style="height:${d.n ? Math.max(22, Math.round((d.n / maxC) * 100)) : 10}%;animation-delay:${i * 0.05}s;"></div></div>
      <span class="bar-day">${esc(d.label)}</span>
    </div>`).join('');
  $('weekly-chart').querySelectorAll('.bar-col').forEach((col) => col.addEventListener('click', () => {
    state.day = days[Number(col.dataset.i)].day;
    showTasks('day');
  }));

  $('course-bars').innerHTML = gc.length ? [...gc].sort((a, b) => b.pct - a.pct).map((c) => `
    <div class="h-bar-row" data-course-id="${esc(c.id)}">
      <span class="h-bar-label">${esc(c.name)}</span>
      <div class="h-bar-track"><div class="h-bar-fill" style="width:${Math.min(100, c.pct)}%;background:${c.color};"></div></div>
      <span class="h-bar-val num" style="color:${c.color};">${c.pct.toFixed(1)}%</span>
    </div>`).join('') : `<div class="empty-note">${t('ov.noGrades')}</div>`;
  $('course-bars').querySelectorAll('.h-bar-row').forEach((r) => r.addEventListener('click', () => openCourse(r.dataset.courseId)));

  const upShow = up.filter((a) => !a.done).concat(up.filter((a) => a.done)).slice(0, 6);
  $('overview-upcoming').innerHTML = upShow.length ? upShow.map(taskCard).join('') : `<div class="empty-note">${scheduleKnown ? t('ov.nothingDue') : '—'}</div>`;
  $('overview-recent').innerHTML = recent.length ? recent.slice(0, 6).map(taskCard).join('') : `<div class="empty-note">${scheduleKnown ? t('ov.nothingRecent') : '—'}</div>`;
  bindTasks($('overview-upcoming'));
  bindTasks($('overview-recent'));
}

function showTasks(filter) {
  AssignmentTools.reset();
  state.statusFilter = filter;
  state.courseFilter = 'all';
  state.search = $('assignment-search').value = '';
  switchView('assignments');
}
const MAX_LIST = 150;
function renderAssignments() {
  const withWork = data.allCourses.filter((c) => data.assignments.some((a) => a.course.id === c.id));
  if (!data.allCourses.some(c => c.id === state.courseFilter)) state.courseFilter = 'all';
  const cf = $('course-filters');
  cf.innerHTML = `<button class="chip ${state.courseFilter === 'all' ? 'active' : ''}" data-cfilter="all">${t('as.allCourses')}</button>` +
    withWork.map((c) => `<button class="chip ${state.courseFilter === c.id ? 'active' : ''}" data-cfilter="${esc(c.id)}"><span class="course-dot" style="background:${c.color};margin-right:4px;"></span>${esc(c.name)}</button>`).join('');
  cf.querySelectorAll('[data-cfilter]').forEach((b) => b.addEventListener('click', () => { state.courseFilter = b.dataset.cfilter; renderAssignments(); }));
  document.querySelectorAll('#status-filters .chip').forEach((b) => b.classList.toggle('active', b.dataset.filter === state.statusFilter));
  $('layout-grid').classList.toggle('active', state.layout === 'grid');
  $('layout-compact').classList.toggle('active', state.layout === 'compact');

  const q = state.search.trim().toLowerCase();
  const f = state.statusFilter;
  $('day-filter').hidden = f !== 'day';
  if (f === 'day') $('day-filter').textContent = new Date(state.day).toLocaleDateString(locale(), { timeZone: 'UTC' });
  const soonest = f === 'upcoming' || f === 'soon';
  const list = data.assignments.filter((a) => {
    if (!AssignmentTools.match(a)) return false;
    if (state.courseFilter !== 'all' && a.course.id !== state.courseFilter) return false;
    if (f === 'todo' && a.done) return false;
    if (f === 'day' && (a.done || a.day !== state.day)) return false;
    if (f === 'upcoming' && !(a.due != null && a.due >= now())) return false;
    if (f === 'soon' && !(a.due != null && a.due >= now() && a.due - now() <= 48 * HOUR)) return false;
    if (f === 'recent' && !(a.due != null && a.due < now() && now() - a.due < 14 * DAY)) return false;
    if (f === 'missing' && !a.missing) return false;
    if (f === 'done' && !a.done) return false;
    if (q && !`${a.title} ${a.course.name} ${a.type}`.toLowerCase().includes(q)) return false;
    return true;
  }).sort((x,y)=>AssignmentTools.compare(x,y,soonest));

  const box = $('full-assignment-list');
  box.className = `assignment-list ${state.layout === 'compact' ? 'compact' : ''}`;
  const visible = state.visible || MAX_LIST;
  box.innerHTML = list.length
    ? list.slice(0, visible).map(a=>taskCard(a,true)).join('')
    : '<div class="empty-note">' + t('as.none') + '</div>';
  $('more-items').hidden = list.length <= visible;
  $('more-items').onclick = () => { state.visible = visible + MAX_LIST; renderAssignments(); };
  bindTasks(box);
  AssignmentTools.render(list.slice(0,visible),box);
}

function renderCourses() {
  $('courses-summary-pill').textContent = t('co.count', { n: data.courses.filter((c) => c.current).length });
  $('courses-grid').innerHTML = data.courses.map((c, i) => {
    const todo = data.assignments.filter((a) => a.course.id === c.id && !a.done).length;
    const graded = (c.gradebook || []).reduce((s, p) => s + p.items.filter((x) => x.grade !== null).length, 0);
    const col = c.color;
    return `<article class="course-card anim-rise" style="--course-color:${col};animation-delay:${i * 0.04}s;cursor:pointer;" data-course-card="${esc(c.id)}">
      <div class="course-head">
        <div style="min-width:0;"><h3 class="course-name"><button type="button"><span class="folder-tab"></span>${esc(c.name)}</button></h3><div class="course-code">${esc(c.section || '')}${!c.current ? ` · ${t('co.past')}` : ''}</div></div>
        ${ring(c.pct ?? 0, col, pctText(c.grade))}
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:0.75rem;">
        <span class="num" style="font-size:1.35rem;font-weight:760;color:${col};">${esc(pctText(c.grade))}</span>
        <span class="badge-soft" style="background:color-mix(in srgb, ${col} 12%, transparent);color:${col};">${c.loading ? '…' : t('co.todo', { n: todo })}</span>
      </div>
      ${Workspace.grades(c)}
      <div class="course-foot"><span class="num">${pointsText(c)}</span><span>${t('co.graded', { n: graded })}</span>${c.error ? `<span style="color:var(--coral);">!</span>` : ''}</div>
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
}

function syncMessage(errors) {
  // Display only known local translations and numeric counts, never upstream text.
  const messages = [];
  for (const { scope, reason, count } of errors) {
    const label = 'sync.scope.' + scope;
    const detail = 'sync.reason.' + reason;
    if (!Object.hasOwn(I18N.en, label) || !Object.hasOwn(I18N.en, detail)) continue;
    const n = Number.isSafeInteger(count) && count > 1 ? ' ×' + count : '';
    messages.push(t(label) + ' (' + t(detail) + ')' + n);
  }
  return messages.length ? t('sync.partial') + ' ' + messages.join(' · ') : t('partial');
}

function renderAll() {
  if (!data) return;
  $('user-display').textContent = data.user.name || '';
  $('user-avatar').textContent = data.user.initials;
  if (data.fetchedAt) $('sync-status').textContent = t('ov.updated', { time: new Date(data.fetchedAt).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' }) });
  $('partial-sync').classList.toggle('hidden', data.complete || state.view === 'calendar');
  $('partial-sync').textContent = data.complete ? '' : syncMessage(data.errors);
  renderOverview();
  renderAssignments();
  renderCourses();
  renderAccount();
  Workspace.render();
  if (state.view === 'calendar') PlannerCalendar.render();
  if (state.view === 'course') { if (getC(course.id)) renderCourse(true); else switchView('courses'); } // edited, or deleted/archived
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

  const graded = a.grade != null;
  const canMark = !a.fixed && !!data.snapshot;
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
          ${a.due != null ? esc(t('m.due', { when: Workspace.date(a.dueAt) })) + ' · ' : ''}${statusBadge(a)}
        </div>
      </div>
    </div>
    ${Workspace.details(a)}
    ${a.description ? `<p class="desc">${esc(a.description)}</p>` : ''}
    <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:0.5rem;">
      ${canMark ? `<button class="btn ${a.done ? 'btn-ghost' : 'btn-primary'}" id="detail-toggle-done">${a.done ? t('m.markUndone') : t('m.markDone')}</button>` : '<span></span>'}
      ${a.url ? `<a href="${esc(a.url)}" target="_blank" rel="noopener" class="btn btn-ghost">${t('m.open')}</a>` : ''}
    </div>
    ${a.manual ? '' : '<div id="assign-files"></div>' + docsSection(a)}
    ${a.hasDropbox || a.canSubmit ? `
      <button class="btn btn-ghost" id="check-submission">${t('ti.check')}</button>
      <p id="check-result" role="status"></p>
    ` : ''}
    ${a.canSubmit ? `
    <div class="turnin-box">
      <div class="section-label" style="margin-top:0;">${t('ti.title')}${a.confirmed ? ` · <span style="color:var(--sage);">${t('ti.again')}</span>` : ''}</div>
      <div class="field"><label class="field-label" for="ti-files">${t('ti.files')}</label><input id="ti-files" type="file" multiple></div>
      <div class="field"><label class="field-label" for="ti-text">${t('ti.text')}</label><textarea class="input" id="ti-text"></textarea></div>
      <p class="hint">${t('ti.note')}</p>
      <button type="button" class="btn btn-primary" id="ti-send">${t('ti.send')}</button>
      <p class="form-msg" id="ti-msg"></p>
    </div>` : ''}`;
  openModal('modal-detail');
  $('detail-close-x').onclick = () => closeModal('modal-detail');
  if (canMark) $('detail-toggle-done').onclick = async () => { await toggleDone(a.id); if (getA(a.id)) openAssignment(a.id); };
  if (a.canSubmit) $('ti-send').onclick = () => turnIn(a);
  Workspace.bind(a);
  if (!a.manual) { bindDocs(a); loadAssignmentFiles(a); }
  if (a.hasDropbox || a.canSubmit) {
    const check = $('check-submission');
    const result = $('check-result');
    check.onclick = async () => {
      check.disabled = true;
      try {
        const params = new URLSearchParams({sectionId:a.sectionId, assignmentId:a.sourceId});
        const receipt = await call('GET', '/api/me/submission?' + params);
        a.submissionChecked = true;
        a.submission = receipt.confirmed ? 'confirmed' : 'unknown';
        rememberSubmission(a);
        result.textContent = receipt.confirmed ? t('ti.found') : t('ti.none');
        renderAll();
      } catch {
        result.textContent = t('ti.unknown');
      } finally {
        check.disabled = false;
      }
    };
  }
}

function rememberSubmission(a) {
  setProgress(a);
  // Keep verified state when a personal edit rebuilds the view.
  const raw = data.raw.assignments.find(row => row.id === a.sourceId && row.sectionId === a.sectionId);
  if (raw) Object.assign(raw, {submission:a.submission, submissionChecked:a.submissionChecked});
}

async function turnIn(a) {
  const msg = $('ti-msg');
  const files = [...$('ti-files').files];
  const text = $('ti-text').value;
  msg.className = 'form-msg';
  if (files.length && text.trim()) return (msg.textContent = t('ti.choose'));
  if (!files.length && !text.trim()) return (msg.textContent = t('ti.pick'));
  const big = files.find((f) => f.size > 25 * 1024 * 1024);
  if (big) return (msg.textContent = t('ti.big', { name: big.name }));
  if (!confirm(t('ti.confirm', { title: a.original.title }))) return;
  const button = $('ti-send');
  button.disabled = true;
  try {
    const fileIds = [];
    for (const [i, f] of files.entries()) {
      msg.textContent = t('ti.uploading', { i: i + 1, n: files.length, name: f.name });
      fileIds.push(await uploadOne(f));
    }
    msg.textContent = t('ti.sending');
    const r = await call('POST', '/api/me/submit', { sectionId: a.sectionId, assignmentId: a.sourceId, fileIds, text: fileIds.length ? undefined : text });
    a.submission = 'confirmed';
    rememberSubmission(a);
    msg.className = 'form-msg ok';
    msg.textContent = r.late ? t('ti.late') : t('ti.ok');
    renderAll();
    load(true, true);
  } catch (e) {
    msg.textContent = e.message;
    button.disabled = false;
  }
}

function trendHTML(c) {
  const periods = c.gradebook || [];
  const trend = (periods.every(p => p.start) ? periods : []).map((p) => num(p.grade)).filter((v) => v !== null).reverse(); // oldest first
  if (trend.length < 2) return '';
  const lo = Math.min(...trend) - 3, hi = Math.max(...trend) + 3;
  const step = 288 / (trend.length - 1);
  const xy = trend.map((v, i) => [16 + i * step, 72 - ((v - lo) / (hi - lo || 1)) * 60]);
  return `<div style="padding:0.9rem 1rem;border-radius:var(--radius-md);background:var(--surface-elevated);border:1px solid var(--border);margin-bottom:1rem;">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.5rem;">
      <span style="font-size:0.82rem;font-weight:600;color:var(--text-muted);">${t('co.trend')}</span>
      <strong class="num" style="color:${c.color};font-size:1.05rem;">${esc(pctText(c.grade))}</strong>
    </div>
    <svg viewBox="0 0 320 84" style="width:100%;height:84px;overflow:visible;">
      <polyline fill="none" stroke="${c.color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" points="${xy.map((p) => p.join(',')).join(' ')}"/>
      ${xy.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4.5" fill="var(--surface)" stroke="${c.color}" stroke-width="2.5"/>`).join('')}
    </svg></div>`;
}
function gradebookHTML(c) {
  const periods = c.gradebook || [];
  if (!periods.length) return `<p class="hint">${t('co.noGradebook')}</p>`;
  return periods.map((p) => `
    <div class="gb-period">
      <div class="gb-period-head"><span>${esc(p.title)}</span><span class="num" style="color:${c.color};">${esc(pctText(p.grade))}</span></div>
      ${p.categories.some(k=>k.grade!=null) ? `<div class="gb-cats">${p.categories.filter(k=>k.grade!=null).map((k) => `<span class="chip">${esc(k.title)}: ${esc(pctText(k.grade))}</span>`).join('')}</div>` : ''}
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
    </div>`).join('');
}

// One course: header (grade, points) + tabs: assignments, files & materials, grades.
const course = { id: null, tab: 'files', stack: [] };
function openCalculator(id) {
  if(!getC(id)) return;
  if(course.id!==id) course.stack=[{id:'0',title:t('mat.top')}];
  course.id=id;
  course.tab='grades';
  switchView('course');
  $('calculator').open=true;
  $('lab-course').focus();
}
function openCourse(id) {
  const c = getC(id);
  if (!c) return;
  if (course.id !== c.id) { course.id = c.id; course.tab = c.manual ? 'assign' : 'files'; course.stack = [{ id: '0', title: t('mat.top') }]; }
  switchView('course');
}
// Points are a plain sum. Teachers can weight categories, so they are never shown as the grade.
const pointsText = (c) => c.points ? esc(t('co.points', { e: c.points.earned, p: c.points.possible })) : t('co.noPoints');
function pointsNote(c) {
  const official = num(c.grade), raw = c.points.earned / c.points.possible * 100;
  return official !== null && Math.abs(raw - official) > 0.5
    ? t('co.pointsDiffer', { raw: raw.toFixed(1) + '%', grade: pctText(c.grade) }) : t('co.pointsNote');
}
// keepFiles: the data changed but the open folder did not, so don't load it again.
function renderCourse(keepFiles = false) {
  const c = getC(course.id);
  if (!c) return;
  $('course-head').style.setProperty('--course-color', c.color);
  $('course-head').innerHTML = `<div class="course-hero">
    <div style="min-width:0;">
      <h1><span class="folder-tab"></span>${esc(c.name)}</h1>
      <div class="hint">${esc(c.section || '')}${!c.current ? ' · ' + t('co.past') : ''}</div>
    </div>
    <div style="display:flex;align-items:center;gap:0.8rem;">
      <div style="text-align:right;">
        <div class="big num" style="color:${c.color};">${esc(pctText(c.grade))}</div>
        <div class="course-points num">${pointsText(c)}</div>
      </div>
      ${ring(c.pct ?? 0, c.color, pctText(c.grade))}
    </div>
  </div><button type="button" class="btn btn-ghost" id="open-calculator">${lang==='zh'?'成绩模拟器':'What-if grade calculator'}</button>${c.gradeUnknown ? `<p class="banner" role="status" style="margin:0.8rem 0 0;">${t('co.gradeUnknown')}</p>` : ''}${c.points ? `<p class="hint" id="points-note" style="margin:0.6rem 0 0;">${esc(pointsNote(c))}</p>` : ''}
  ${c.error ? `<p class="banner" style="margin:0.8rem 0 0;">${t('co.loadErr')}</p>` : ''}${Workspace.details(c)}`;
  $('open-calculator').onclick=()=>openCalculator(c.id);
  Workspace.bind(c); // Customize is on every tab
  document.querySelector('#course-tabs [data-ctab="files"]').classList.toggle('hidden', c.manual); // personal courses have no Schoology files
  document.querySelectorAll('#course-tabs [data-ctab]').forEach((b) => b.classList.toggle('active', b.dataset.ctab === course.tab));
  const body = $('course-body');
  if (course.tab === 'assign') {
    const mine = data.assignments.filter((a) => a.course.id === c.id);
    const up = mine.filter((a) => a.due != null && a.due >= now()).sort((x, y) => x.due - y.due);
    const rest = mine.filter((a) => !(a.due != null && a.due >= now())).sort((x, y) => (y.due || 0) - (x.due || 0));
    body.innerHTML = mine.length ? `<div class="assignment-list compact" id="course-assign">${[...up, ...rest].slice(0, 300).map(taskCard).join('')}</div>` : `<div class="empty-note">${t('co.assignNone')}</div>`;
    if (mine.length) bindTasks($('course-assign'));
  } else if (course.tab === 'grades') {
    const keepOpen = keepFiles && body.querySelector('#calculator')?.open;
    const tr=(en,zh)=>lang==='zh'?zh:en;
    body.innerHTML = `<details id="calculator" class="card" ${keepOpen?'open':''}>
      <summary>${tr('What-if grade calculator','成绩模拟器')}</summary>
      <label>${tr('Course','课程')} <select id="lab-course">${data.courses.map((item,i)=>
        `<option value="${i}" ${item===c?'selected':''}>${esc(item.title)}</option>`).join('')}</select></label>
      <div id="grade-lab"></div></details>${trendHTML(c)}${gradebookHTML(c)}`;
    $('lab-course').onchange=e=>openCalculator(data.courses[+e.target.value].id);
    const periods=c.labPeriods.length ? c.labPeriods :
      [{live:true,temporary:true,unavailable:c.unavailable,sectionId:c.id,title:tr('Manual scenario','手动模拟'),grade:null,items:[],issues:['partial']}];
    GradeLab.mount($('grade-lab'),periods,lang,c.gradeOwner);
  } else if (!keepFiles) {
    loadMaterials();
  }
}
const matIcon = (it) => it.kind === 'folder' ? '<span class="doc-icon folder">▸</span>'
  : it.kind === 'file' ? docIcon(it.files?.[0]?.name || it.title, 'file')
  : it.kind === 'link' ? '<span class="doc-icon">🔗</span>'
  : `<span class="doc-icon" style="background:var(--accent);">${it.kind === 'assignment' ? '✎' : it.kind === 'page' ? '¶' : '?'}</span>`;
// Open a Schoology file: our server swaps its path for a temporary link, then the browser loads it
// straight from Schoology. The tab is opened first, or the phone would block it as a pop-up.
async function openFile(path, fallback) {
  const tab = window.open('', '_blank');
  if (tab) tab.opener = null;
  showToast(t('file.opening'));
  try {
    const { url } = await call('POST', '/api/me/file', { path });
    if (!safeUrl(url)) throw new Error(t('err.server'));
    if (tab) tab.location.replace(url); else location.href = url;
  } catch (e) {
    // Schoology refuses a few files (404 here): those only open on its own page.
    const page = e.status === 404 ? safeUrl(fallback) : null;
    if (page && tab) tab.location.replace(page); else tab?.close();
    showToast(e.status === 404 ? t('file.blocked') : e.message);
  }
}
const fileRow = (f, i, group, meta = '') => `<button type="button" class="mat-row" data-file="${group}:${i}" ${f.path ? '' : 'disabled'}>${docIcon(f.ext ? 'x.' + f.ext : f.name, 'file')}
  <span class="mat-title">${esc(f.name)}<small>${esc([f.ext.toUpperCase(), fmtSize(f.size), meta].filter(Boolean).join(' · '))}</small></span><span></span></button>`;
// Teacher attachments + the student's turned-in files, loaded when an assignment is opened.
async function loadAssignmentFiles(a) {
  const box = $('assign-files');
  if (!box) return;
  box.innerHTML = `<p class="hint">${t('mat.loading')}</p>`;
  try {
    const r = await call('GET', '/api/me/assignment/files?' + new URLSearchParams({ sectionId: a.sectionId, assignmentId: a.sourceId }));
    if ($('assign-files') !== box) return; // another assignment was opened meanwhile
    const part = (title, rows) => (rows ? `<div class="section-label">${title}</div>${rows}` : '');
    box.innerHTML = (r.partial ? `<p class="banner" role="status">${t('file.partial')}</p>` : '') + part(t('file.attached'), r.files.map((f, i) => fileRow(f, i, 'files')).join('') + r.links.map((l) =>
        `<a class="mat-row" href="${esc(safeUrl(l.url) || '#')}" target="_blank" rel="noopener"><span class="doc-icon">🔗</span><span class="mat-title">${esc(l.title)}<small>${t('mat.kind.link')}</small></span><span></span></a>`).join(''))
      + part(t('file.mine'), r.submitted.map((f, i) => fileRow(f, i, 'submitted', f.at ? fmtDay(f.at) : '')).join(''));
    box.querySelectorAll('[data-file]').forEach((b) => (b.onclick = () => { const [g, i] = b.dataset.file.split(':'); openFile(r[g][Number(i)].path, a.url); }));
  } catch (e) { if ($('assign-files') === box) box.innerHTML = `<p class="hint">${esc(e.message)}</p>`; }
}
const fmtSize = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n >= 1024 ? Math.round(n / 1024) + ' KB' : n ? n + ' B' : '');
async function loadMaterials() {
  const c = getC(course.id);
  const body = $('course-body');
  const here = course.stack[course.stack.length - 1];
  const crumbs = course.stack.map((f, i) => `${i ? '<span>›</span>' : ''}<button type="button" data-mcrumb="${i}">${esc(f.title)}</button>`).join('');
  body.innerHTML = `<div class="picker-crumbs">${crumbs}</div><div id="mat-list"><div class="empty-note">${t('mat.loading')}</div></div>`;
  body.querySelectorAll('[data-mcrumb]').forEach((b) => (b.onclick = () => { course.stack = course.stack.slice(0, Number(b.dataset.mcrumb) + 1); loadMaterials(); }));
  try {
    const r = await call('GET', `/api/me/course/materials?section=${encodeURIComponent(c.id)}&folder=${encodeURIComponent(here.id)}`);
    if (course.id !== c.id || course.tab !== 'files' || course.stack[course.stack.length - 1] !== here) return; // moved on meanwhile
    // One row per file, so each can be opened on its own.
    const items = (r.items || []).flatMap((it) => it.kind === 'file' && it.files?.length > 1 ? it.files.map((f) => ({ ...it, title: f.name, files: [f] })) : [it]);
    $('mat-list').innerHTML = (r.partial ? `<p class="banner" role="status">${t('mat.partial')}</p>` : '') + (items.length ? items.map((it, i) => {
      const meta = [t('mat.kind.' + it.kind), it.files?.length ? it.files.map((f) => [f.ext.toUpperCase(), fmtSize(f.size)].filter(Boolean).join(' ')).join(', ') : '', it.desc].filter(Boolean).join(' · ');
      const inner = `${matIcon(it)}<span class="mat-title">${esc(it.title)}<small>${esc(meta)}</small></span><span class="hint">${it.kind === 'folder' ? '›' : ''}</span>`;
      if (it.kind === 'folder' || it.kind === 'assignment' || it.files?.[0]?.path) return `<button type="button" class="mat-row" data-mat="${i}">${inner}</button>`;
      const u = safeUrl(it.url);
      return u ? `<a class="mat-row" href="${esc(u)}" target="_blank" rel="noopener">${inner}</a>` : `<div class="mat-row">${inner}</div>`;
    }).join('') : r.partial ? '' : `<div class="empty-note">${t('mat.empty')}</div>`);
    $('mat-list').querySelectorAll('[data-mat]').forEach((b) => (b.onclick = () => {
      const it = items[Number(b.dataset.mat)];
      if (it.kind === 'folder') { course.stack.push({ id: it.id, title: it.title }); return loadMaterials(); }
      if (it.kind === 'file') return openFile(it.files[0].path, it.url);
      const a = data.assignments.find((x) => String(x.sourceId) === it.id && x.course.id === c.id);
      if (a) openAssignment(a.id); else if (safeUrl(it.url)) window.open(it.url, '_blank', 'noopener');
    }));
  } catch (e) {
    if ($('mat-list')) $('mat-list').innerHTML = `<p class="banner">${esc(e.message)}</p>`;
  }
}
document.querySelectorAll('#course-tabs [data-ctab]').forEach((b) => (b.onclick = () => { course.tab = b.dataset.ctab; renderCourse(); }));
$('course-back').onclick = () => switchView('courses');

// My Schoology resources (Account page), loaded when the Account page opens.
let resourcesLoaded = false;
async function loadResources() {
  if (resourcesLoaded) return;
  resourcesLoaded = true;
  $('resources').innerHTML = `<div class="hint">${t('res.loading')}</div>`;
  try {
    const { collections, partial } = await call('GET', '/api/me/resources');
    $('resources').innerHTML = (partial ? `<p class="banner" role="status">${t('res.partial')}</p>` : '') + (collections.length ? collections.map((col) => `<div class="res-group">
      <h3>${esc(col.title)} <span class="badge-soft ${col.mine ? 'badge-sage' : ''}">${col.mine ? t('res.mine') : t('res.group')}</span></h3>
      ${col.items === null ? `<div class="hint">${t('res.na')}</div>` : col.items.length ? col.items.map((it) => {
        const u = safeUrl(it.url);
        const inner = `${docIcon(it.title, it.kind === 'folder' ? 'folder' : 'file', u)}<span class="mat-title">${esc(it.title)}<small>${esc(it.kind)}</small></span><span class="hint">${u ? t('mat.open') : ''}</span>`;
        return u ? `<a class="mat-row" href="${esc(u)}" target="_blank" rel="noopener">${inner}</a>` : `<div class="mat-row">${inner}</div>`;
      }).join('') : `<div class="hint">${t('res.empty')}</div>`}
    </div>`).join('') : partial ? '' : `<div class="hint">${t('res.none')}</div>`);
  } catch (e) {
    resourcesLoaded = false;
    $('resources').innerHTML = `<p class="banner">${esc(e.message)}</p>`;
  }
}

/* ---------- Documents linked to assignments (Word / OneDrive / any link) ---------- */
let extrasLoaded = false, msStartup = false;
let links = {}; // "sectionId:assignmentId" -> [{id, kind, itemId, name, webUrl, via, at}]
let ms = { enabled: false, mock: false, calendar: false, connected: false, account: null };
const linksOf = (a) => a.manual ? [] : links[`${a.sectionId}:${a.sourceId}`] || [];
async function loadLinks() {
  try { links = (await call('GET', '/api/me/links')).links || {}; } catch {}
  if (data) renderAll();
}
// A transition supersedes every earlier status request, including failures.
let msRevision = 0;
function clearMs() {
  msRevision++;
  ms = { ...ms, connected: false, account: null, connectionId: null };
  renderMsCard();
}
async function loadMs() {
  if (!ms.enabled || leaving) return;
  const revision = ++msRevision;
  try {
    const status = await call('GET', '/api/me/ms');
    if (revision !== msRevision || leaving) return;
    ms = { ...ms, ...status };
    renderMsCard();
  } catch {
    if (revision === msRevision && !leaving) clearMs();
  }
}
function resetMsAndReload() {
  clearMs();
  return loadMs();
}
// Notify other tabs without storing a Microsoft identity or any events.
const notifyMs = () => localStorage.setItem('sap_ms_changed', String(Date.now()));
window.addEventListener('storage', e => {
  if (e.key === 'sap_ms_changed' && currentTab() && !leaving) resetMsAndReload();
});
function docIcon(name, kind, url) {
  if (kind === 'folder') return '<span class="doc-icon folder">▸</span>';
  const ext = (String(name).match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();
  if (['doc', 'docx'].includes(ext)) return '<span class="doc-icon w">W</span>';
  if (ext === 'pdf') return '<span class="doc-icon pdf">PDF</span>';
  if (/notability\.com/.test(url || '')) return '<span class="doc-icon n">N</span>';
  return '<span class="doc-icon">🔗</span>';
}
function docsSection(a) {
  const list = linksOf(a);
  return `<div class="docs-box">
    <div class="section-label" style="margin-top:0;">${t('doc.title')}</div>
    ${list.length ? list.map((l) => `<div class="doc-row">
        ${docIcon(l.name, l.kind, l.webUrl)}
        <span class="doc-name">${esc(l.name)}<small>${esc(t('doc.via.' + l.via))} · ${esc(fmtDay(Date.parse(l.at)))}</small></span>
        ${safeUrl(l.webUrl) ? `<a class="btn btn-ghost" style="padding:0.3rem 0.6rem;" href="${esc(safeUrl(l.webUrl))}" target="_blank" rel="noopener">${t('doc.open')}</a>` : '<span></span>'}
        <button type="button" class="icon-x" data-unlink="${esc(l.id)}" aria-label="${esc(t('doc.remove'))}" title="${esc(t('doc.remove'))}">✕</button>
      </div>`).join('') : `<div class="hint">${t('doc.none')}</div>`}
    <div class="doc-actions">
      ${ms.enabled && ms.connected ? `<button type="button" class="btn btn-primary" id="doc-create">${t('doc.create')}</button>
        <button type="button" class="btn btn-ghost" id="doc-pick">${t('doc.pick')}</button>` : ''}
      ${ms.enabled && !ms.connected ? `<button type="button" class="btn btn-ghost" id="doc-connect">${t('doc.connect')}</button>` : ''}
      <button type="button" class="btn btn-ghost" id="doc-paste-toggle">${t('doc.paste')}</button>
    </div>
    ${ms.enabled && !ms.connected ? `<p class="hint" style="margin:0.5rem 0 0;">${t('doc.connectHint')}</p>` : ''}
    <div class="doc-paste hidden" id="doc-paste">
      <input class="input" id="doc-url" type="url" inputmode="url" placeholder="${esc(t('doc.pastePh'))}">
      <input class="input" id="doc-name" maxlength="120" placeholder="${esc(t('doc.namePh'))}">
      <button type="button" class="btn btn-primary" id="doc-save">${t('doc.save')}</button>
    </div>
    <p class="form-msg" id="doc-msg"></p>
  </div>`;
}
const linkBody = (a, extra) => ({ sectionId: a.sectionId, assignmentId: a.sourceId, ...extra });
function linked(a, link, msgKey) {
  const key = `${a.sectionId}:${a.sourceId}`;
  links[key] = [...(links[key] || []).filter((l) => l.id !== link.id), link];
  showToast(t(msgKey, { name: link.name }));
  renderAll();
  openAssignment(a.id);
}
function bindDocs(a) {
  const connection = ms;
  const msg = () => $('doc-msg');
  const fail = (e) => {
    if (connection !== ms || leaving) return;
    if (e.code === 'ms_signed_out') clearMs();
    msg().className = 'form-msg';
    msg().textContent = e.message;
  };
  document.querySelectorAll('[data-unlink]').forEach((b) => (b.onclick = async () => {
    const l = linksOf(a).find((x) => x.id === b.dataset.unlink);
    if (!l || !confirm(t('doc.removeConfirm', { name: l.name }))) return;
    try {
      await call('DELETE', '/api/me/links', linkBody(a, { linkId: l.id }));
      const key = `${a.sectionId}:${a.sourceId}`;
      links[key] = (links[key] || []).filter((x) => x.id !== l.id);
      renderAll();
      openAssignment(a.id);
    } catch (e) { fail(e); }
  }));
  $('doc-paste-toggle').onclick = () => { $('doc-paste').classList.toggle('hidden'); $('doc-url').focus(); };
  $('doc-save').onclick = async () => {
    $('doc-save').disabled = true;
    try {
      const r = await call('POST', '/api/me/links', linkBody(a, { url: $('doc-url').value, name: $('doc-name').value }));
      linked(a, r.link, 'doc.linked');
    } catch (e) { fail(e); $('doc-save').disabled = false; }
  };
  if ($('doc-connect')) $('doc-connect').onclick = msConnect;
  if ($('doc-create')) $('doc-create').onclick = async () => {
    const b = $('doc-create');
    b.disabled = true;
    b.textContent = t('doc.creating');
    try {
      const r = await call('POST', '/api/me/ms/create', linkBody(a, { title: a.title, course: a.course.name }));
      linked(a, r.link, 'doc.created');
      if (safeUrl(r.link.webUrl)) window.open(r.link.webUrl, '_blank', 'noopener');
    } catch (e) { fail(e); b.disabled = false; b.textContent = t('doc.create'); }
  };
  if ($('doc-pick')) $('doc-pick').onclick = () => openPicker(a);
}

// OneDrive picker
const picker = { a: null, stack: [], q: '', timer: null };
function openPicker(a) {
  picker.a = a;
  picker.stack = [{ id: 'root', name: t('pk.root') }];
  picker.q = '';
  $('picker-search').value = '';
  $('picker-for').textContent = t('pk.for', { title: a.title });
  openModal('modal-picker');
  loadPicker();
}
async function loadPicker() {
  const connection = ms;
  const list = $('picker-list');
  const here = picker.stack[picker.stack.length - 1];
  $('picker-crumbs').innerHTML = picker.q ? '' : picker.stack.map((f, i) =>
    `${i ? '<span>›</span>' : ''}<button type="button" data-crumb="${i}">${esc(f.name)}</button>`).join('');
  $('picker-crumbs').querySelectorAll('[data-crumb]').forEach((b) => (b.onclick = () => { picker.stack = picker.stack.slice(0, Number(b.dataset.crumb) + 1); loadPicker(); }));
  list.innerHTML = `<div class="empty-note">${t('pk.loading')}</div>`;
  $('picker-msg').textContent = '';
  try {
    const qs = picker.q ? 'q=' + encodeURIComponent(picker.q) : 'folder=' + encodeURIComponent(here.id);
    const { items } = await call('GET', '/api/me/ms/files?' + qs);
    if (connection !== ms || leaving) return;
    list.innerHTML = items.length ? items.map((it) => `<button type="button" class="picker-row" data-item="${esc(it.id)}" data-kind="${it.kind}" data-name="${esc(it.name)}">
        ${docIcon(it.name, it.kind)}
        <span class="doc-name">${esc(it.name)}<small>${it.kind === 'folder' ? (it.count ?? '') + '' : esc(it.modified ? fmtDay(Date.parse(it.modified)) : '')}</small></span>
        <span class="hint">${it.kind === 'folder' ? '›' : ''}</span>
      </button>`).join('') : `<div class="empty-note">${t('pk.empty')}</div>`;
    list.querySelectorAll('[data-item]').forEach((b) => (b.onclick = () => pickItem(b.dataset)));
  } catch (e) {
    if (connection !== ms || leaving) return;
    list.innerHTML = '';
    $('picker-msg').textContent = e.message;
    if (e.code === 'ms_signed_out') clearMs();
  }
}
async function pickItem(d) {
  if (d.kind === 'folder') {
    picker.q = '';
    $('picker-search').value = '';
    picker.stack.push({ id: d.item, name: d.name });
    return loadPicker();
  }
  try {
    const r = await call('POST', '/api/me/links', linkBody(picker.a, { itemId: d.item }));
    closeModal('modal-picker');
    linked(picker.a, r.link, 'doc.linked');
  } catch (e) { $('picker-msg').textContent = e.message; }
}
$('picker-search').addEventListener('input', (e) => {
  clearTimeout(picker.timer);
  picker.timer = setTimeout(() => { picker.q = e.target.value.trim(); loadPicker(); }, 350);
});

// Microsoft connect / disconnect (Account page)
async function msConnect() {
  try {
    const r = await call('POST', '/api/me/ms/start', { returnTo: location.origin + location.pathname });
    location.href = r.url.startsWith('/') ? API + r.url : r.url;
  } catch (e) { showToast(e.message); }
}
function renderMsCard() {
  OutlookCalendar.sync();
  if (data && state.view === 'calendar') PlannerCalendar.render(); // its Outlook box and events
  $('ms-card').classList.toggle('hidden', !ms.enabled);
  if (!ms.enabled) return;
  $('ms-mock').classList.toggle('hidden', !ms.mock);
  $('ms-status').textContent = ms.connected ? t('ms.connected', { name: ms.account?.name || '' }) : t('ms.notConnected');
  $('ms-connect').classList.toggle('hidden', ms.connected);
  $('ms-disconnect').classList.toggle('hidden', !ms.connected);
}
$('ms-connect').onclick = msConnect;
$('ms-disconnect').onclick = async () => {
  clearMs();
  const revision = msRevision;
  try {
    await call('POST', '/api/me/ms/disconnect');
    if (!leaving && revision === msRevision) notifyMs();
  } catch (e) {
    if (leaving || revision !== msRevision) return;
    showToast(e.message);
    loadMs();
  }
};
// Back from Microsoft: #ms_handoff=… (collect the sign-in with this session) or #ms_error=…
async function takeMsFromHash() {
  if (!location.hash.includes('ms_')) return;
  const h = new URLSearchParams(location.hash.slice(1));
  history.replaceState(null, '', location.pathname + location.search);
  if (h.get('ms_error')) { showToast(h.get('ms_error')); $('ms-msg').textContent = h.get('ms_error'); return; }
  if (!h.get('ms_handoff') || !localStorage.getItem('token')) return;
  clearMs();
  const revision = msRevision;
  try {
    const r = await call('POST', '/api/me/ms/finish', { handoff: h.get('ms_handoff') });
    if (leaving || revision !== msRevision) return;
    ms = { ...ms, connected: true, account: r.account, connectionId: r.connectionId };
    notifyMs();
    renderMsCard();
    showToast(t('ms.done'));
  } catch (e) { if (!leaving && revision === msRevision) $('ms-msg').textContent = e.message; }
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

let loading = false;
async function load(refresh = false, quiet = false) {
  if (loading) return;
  loading = true;
  if (!data) setSignedIn(true);
  if (refresh) OutlookCalendar.refresh();
  $('btn-refresh').classList.add('spinning');
  if (!quiet) $('sync-status').textContent = t('ov.loading');
  try {
    const [summary, personal] = await Promise.allSettled([
      call('GET', `/api/me/summary${refresh ? '?refresh=1' : ''}`),
      call('GET', '/api/me/workspace'),
    ]);
    if (leaving) return;
    if (summary.status === 'rejected' && !personal.value && !data) throw summary.reason;
    const raw = summary.value || { ...(data?.raw || {provider:'schoology', user:{}, courses:[], assignments:[]}),
      sync:{complete:false} };
    const latest = personal.value;
    // A slower GET must never replace a newer successful POST.
    const snapshot = data?.snapshot?.version > latest?.version ? data.snapshot : latest;
    data = shape(raw, snapshot);
    if (!extrasLoaded) { extrasLoaded = true; loadLinks(); if (!msStartup) loadMs(); }
    $('dash-error').classList.toggle('hidden',summary.status === 'fulfilled');
    if (summary.status === 'rejected') $('dash-error').textContent = t('err.retry',{msg:summary.reason.message});
    renderAll();
  } catch (e) {
    if (leaving) return;
    $('dash-error').textContent = t('err.retry', { msg: e.message });
    $('dash-error').classList.remove('hidden');
    if (data) renderAll(); else $('sync-status').textContent = '';
  } finally {
    loading = false;
    if (!leaving) $('btn-refresh').classList.remove('spinning');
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

bindAccountDeletion($('btn-disconnect'), showToast);

$('btn-logout').onclick = logout;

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
$('btn-refresh').onclick = () => { SchoolCalendars.reload(true); return load(true); };
$('btn-help').onclick = () => openModal('modal-guide');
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

let runningBuild={}, releaseStatus;
function renderVersion() {
  const tr=(en,zh)=>lang==='zh'?zh:en;
  const unknown=tr('Unavailable','暂无信息');
  const {version,commit,branch,builtAt}=runningBuild;
  const link=/^[0-9a-f]{40}$/.test(commit)?
    `<a rel="noreferrer" target="_blank" href="https://github.com/PQW-6533/student-academic-platform/commit/${commit}">${commit.slice(0,9)}</a>`:unknown;
  const label=version?'v'+esc(version):unknown;
  $('version-footer').innerHTML=`Student Academic Platform · ${label} · ${link}`;
  $('version-title').textContent=tr('Settings · Application version','设置 · 应用版本');
  $('version-info').innerHTML=`${label} · ${link}<br>${tr('Branch','分支')} · ${esc(branch)||unknown}<br>${tr('Built (UTC)','构建时间 (UTC)')} · ${esc(builtAt)||unknown}`;
  $('version-check').textContent=tr('Check for updates','检查更新');
  $('version-check').disabled=releaseStatus==='loading';
  $('version-status').textContent=!releaseStatus?'':releaseStatus==='loading'?tr('Checking…','正在检查…'):
    !releaseStatus.latest?tr('Release check unavailable','暂时无法查询发布版本'):
    (releaseStatus.update?tr('Update available','有新版本'):tr('No newer release','暂无更新'))+' · v'+releaseStatus.latest;
}
$('version-check').onclick=async()=>{
  releaseStatus='loading';
  renderVersion();
  try {
    const response=await fetch('/api/version/latest',{credentials:'omit',redirect:'error',signal:AbortSignal.timeout(8000)});
    releaseStatus=response.ok?await response.json():{};
  } catch {releaseStatus={};}
  renderVersion();
};

function init() {
  Workspace.init();
  applyTheme(themeMode, true);
  applyAccent(localStorage.getItem('sap_accent'));
  applyLang();
  takeSignInFromHash();
  tabToken = localStorage.getItem('token');
  if (sessionStorage.getItem('logout-warning')) {
    sessionStorage.removeItem('logout-warning');
    $('login-msg').textContent = typeof t === 'function' ? t('logout.warn') : 'Signed out locally. Remote sign-out could not be confirmed.';
  }
  const config = call('GET', '/api/config').then((c) => {
    runningBuild=c.build || {};
    renderVersion();
    if (c.schoologySignIn) $('sgy-card').classList.remove('hidden');
    ms.enabled = Boolean(c.microsoft?.enabled);
    ms.mock = Boolean(c.microsoft?.mock);
    ms.calendar = Boolean(c.microsoft?.calendar);
  }).catch(() => {});
  if (localStorage.getItem('token')) {
    msStartup = true;
    config.then(takeMsFromHash).then(() => { if (!ms.connected) loadMs(); });
  }
  const u = localStorage.getItem('username') || '';
  if (!u.startsWith('schoology:')) $('login-username').value = u;
  if (localStorage.getItem('token')) {
    switchView('overview');
    load();
  } else {
    setSignedIn(false);
  }
}
init();
