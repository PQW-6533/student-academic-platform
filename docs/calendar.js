for (const [key,[en,zh]] of Object.entries({
  title:['Calendar','日历'], today:['Today','今天'], previous:['Previous period','上一时段'], next:['Next period','下一时段'],
  provider:['All sources','全部来源'], date:['Select date','选择日期'], overdue:['Overdue','已过期'],
  dateOnly:['No time specified','未指定时间'],
  deadline:['Deadline','截止'], noEvents:['No entries for this date','这一天没有日程'],
  partial:['Some assignments or deadlines could be missing. Refresh to check again.','部分作业或截止日期可能缺失。请刷新后再检查。'],
  schoolTime:['Date-only deadlines follow the school day in Detroit.','仅标明日期的截止日期按底特律当地日期计算。'],
  more:['{n} more','另有 {n} 项'], continues:['Continues','持续中'], ended:['Ends','结束'],
})) {
  I18N.en['cal.'+key] = en;
  I18N.zh['cal.'+key] = zh;
}

const PlannerCalendar = (() => {
  let selected, view, previousDefault, source = '', course = '';
  const shift = Academic.advance;
  const format = (day,opts) => new Date(day).toLocaleDateString(locale(),{timeZone:'UTC',...opts});
  const full = date => format(date,{dateStyle:'full'});
  const monthTitle = date => format(date,{year:'numeric',month:'long'});
  const startWeek = (date,offset) => shift(date,-((new Date(date).getUTCDay()+7-offset)%7));
  const monthStart = date => date.slice(0,8)+'01';
  function changeMonth(date,n) {
    const first = new Date(monthStart(date));
    first.setUTCMonth(first.getUTCMonth()+n);
    const next = first.toISOString().slice(0,10);
    first.setUTCMonth(first.getUTCMonth()+1);
    const last = shift(first.toISOString().slice(0,10),-1);
    const desired = shift(next,Number(date.slice(-2))-1);
    return desired < last ? desired : last;
  }
  const option = (key,title,active) => `<option value="${esc(key)}" ${key===active?'selected':''}>${esc(title)}</option>`;

  function render() {
    const {timezone:tz = zone, weekStart = 0, view:defaultView = 'month'} = data.preferences;
    if (previousDefault !== defaultView) view = previousDefault = defaultView;
    const today = Academic.day(now(),tz);
    selected ||= today;
    const monthly = view==='month';
    const first = monthly ? startWeek(monthStart(selected),weekStart) :
      view==='week' ? startWeek(selected,weekStart) : selected;
    const period = monthly ? monthTitle(selected) : view==='week' ?
      format(first,{dateStyle:'medium'})+' – '+format(shift(first,6),{dateStyle:'medium'}) : full(selected);
    const calendar = Academic.calendar({courses:data.allCourses, assignments:data.assignments, events:data.events});
    const publicSources=SchoolCalendars.render();
    OutlookCalendar.render(first,monthly?shift(first,41):view==='week'?shift(first,6):first);
    const sources = new Set([...calendar.map(e=>e.provider),...(OutlookCalendar.active()?['outlook']:[]),...publicSources]);
    if (!sources.has(source)) source = '';
    if (!data.allCourses.some(c=>c.key===course)) course = '';
    const records = [...calendar,...OutlookCalendar.entries(),...SchoolCalendars.entries(source)].filter(e=>(!source || source===e.provider) && (!course || course===e.courseKey))
      .map(e=>({...e, ...Academic.span(e,tz)}))
      .sort((a,b)=>Number(b.allDay)-Number(a.allDay) || (a.allDay?a.startAt.localeCompare(b.startAt):a.startAt-b.startAt));
    const names = new Map(data.allCourses.map(c=>[c.key,c.name]));
    const byDay = new Map();
    const indexed = records.map((event,i)=>({event,i}));
    const onDay = date => {
      if (!byDay.has(date)) byDay.set(date,indexed.filter(({event:e})=>e.first<=date && e.last>=date));
      return byDay.get(date);
    };
    const time = ms => new Date(ms).toLocaleTimeString(locale(),{timeZone:tz,hour:'numeric',minute:'2-digit',timeZoneName:'short'});
    function entry({event:e,i},date) {
      const deadline = e.kind==='deadline';
      const when = e.allDay ? t(deadline?'cal.dateOnly':'w.allDay') : deadline || e.startAt===e.endAt ? time(e.startAt) :
        (e.first===date ? time(e.startAt) : t('cal.continues'))+' – '+
        (e.last===date ? time(e.endAt) : '…');
      const late = deadline && !e.completed && Academic.cutoff(e.startAt)<now();
      const status = e.completed ? '✓ ' : late ? t('cal.overdue')+' · ' : '';
      const personalMark = deadline && e.completed && e.overrides?.completed && !e.verified;
      const detail = e.publicSources ? SchoolCalendars.detail(e) : e.provider==='outlook' ? OutlookCalendar.detail(e) : [names.get(e.courseKey),e.ical?CalendarFiles.badge(e):'',deadline?t('cal.deadline'):t('w.'+(e.type || 'event')),
        personalMark ? t('w.completed') : '',
        e.conflict ? '⚠ '+t(e.official?'w.official':'w.personal') : ''].filter(Boolean).join(' · ');
      const color = /^#[0-9a-f]{6}$/i.test(e.color) ? e.color : 'var(--accent)';
      const name = [status+e.title,when,detail].join(' · ');
      return `<button type="button" class="cal-entry ${late?'late':''}" data-entry="${i}" style="--mark:${color}"
        aria-label="${esc(name)}" title="${esc(name)}">
        <strong>${esc(status+e.title)}</strong>
        <span>${esc(when)}</span><span>${esc(detail)}</span></button>`;
    }
    const school = date => SchoolCalendars.day(date,source);
    const schoolText = s => [s.title,s.name].filter(Boolean).join(' · ');
    const agendaDay = d => `<section class="cal-agenda">
      <h3>${esc(full(d))}${school(d)?`<span class="cal-school ${school(d).kind}">${esc(schoolText(school(d)))}</span>`:''}</h3>
      <div>${onDay(d).map(item=>entry(item,d)).join('') || `<p class="hint">${t('cal.noEvents')}</p>`}</div></section>`;
    function month() {
      const headings = Array.from({length:7},(_,i)=>`<div class="cal-heading">${format(shift(first,i),{weekday:'short'})}</div>`);
      const cells = [];
      const nextMonth = monthStart(changeMonth(selected,1));
      for (let i=0;i<42;i++) {
        const date = shift(first,i);
        if (i%7===0 && date>=nextMonth) break;
        const off = school(date);
        // The label already says it; the day's list below still has the calendar entry.
        const items = onDay(date).filter(({event:e})=>!(off && e.effect===off.kind));
        cells.push(`<div class="cal-cell ${monthStart(date)!==monthStart(selected)?'outside':''} ${date===selected?'selected':''} ${off?.kind==='closed'?'no-school':''}">
          <button class="cal-date" data-day="${date}" aria-label="${esc([full(date),off&&schoolText(off)].filter(Boolean).join(' · '))}" aria-pressed="${date===selected}"
            ${date===today?'aria-current="date"':''}>${Number(date.slice(-2))}
            ${items.length?`<small>${items.length}</small>`:''}</button>
          ${off?`<button class="cal-school ${off.kind}" data-day="${date}" tabindex="-1" aria-hidden="true" title="${esc(schoolText(off))}"><strong>${esc(off.title)}</strong>${off.name?`<span>${esc(off.name)}</span>`:''}</button>`:''}
          ${items.slice(0,3).map(item=>entry(item,date)).join('')}
          ${items.length>3?`<button class="cal-more" data-day="${date}">${t('cal.more',{n:items.length-3})}</button>`:''}
        </div>`);
      }
      return `<div class="cal-month">${headings.join('')}${cells.join('')}</div>${agendaDay(selected)}`;
    }
    $('calendar-zone').textContent = tz + ' · ' + t('cal.schoolTime');
    $('calendar-incomplete').hidden = data.coverage.assignments && data.coverage.deadlines;
    $('calendar-incomplete').textContent = t('cal.partial') + (data.errors.length ? ' ' + syncMessage(data.errors) : '');
    CalendarFiles.bind(calendar,course,tz);
    $('calendar-settings').disabled = $('new-event').disabled = !data.snapshot;
    $('calendar-settings').onclick = () => Workspace.edit('preferences',{key:'preferences',timezone:tz,view:defaultView,weekStart});
    $('new-event').onclick = () => Workspace.edit('event',{startAt:Academic.fromWall(selected+'T09:00',tz),
      endAt:Academic.fromWall(selected+'T10:00',tz),courseKey:course || null,timezone:tz});
    const body = $('calendar-body');
    body.innerHTML = `<div class="cal-toolbar">
      <h2 aria-live="polite">${esc(period)}</h2>
      <div class="ws-actions">${['month','week','day'].map(v=>`<button data-period="${v}" aria-pressed="${view===v}"
        class="chip ${view===v?'active':''}">${t('w.'+v)}</button>`).join('')}</div></div>
      <div class="cal-toolbar">
        <div class="ws-actions">
          <button class="chip" id="cal-prev" aria-label="${t('cal.previous')}">‹</button>
          <button class="chip" id="cal-today">${t('cal.today')}</button>
          <button class="chip" id="cal-next" aria-label="${t('cal.next')}">›</button>
          <input class="input" type="date" id="cal-date" value="${selected}" aria-label="${t('cal.date')}">
        </div>
        <div class="ws-actions">
          <select class="input" id="cal-provider" aria-label="${t('cal.provider')}">
            ${option('',t('cal.provider'),source)}
            ${[...sources].map(p=>option(p,p==='personal'?t('w.personal'):p==='schoology'?'Schoology':p==='ical'?t('ics.snapshot'):p==='outlook'?'Outlook':SchoolCalendars.label(p),source)).join('')}
          </select>
          <select class="input" id="cal-course" aria-label="${t('w.course')}">
            ${option('',t('as.allCourses'),course)}
            ${[...names].map(([k,name])=>option(k,name,course)).join('')}
          </select>
        </div></div>
      ${monthly?month():Array.from({length:view==='week'?7:1},(_,i)=>agendaDay(shift(first,i))).join('')}`;
    function redraw(selector) {
      render();
      body.querySelector(selector)?.focus({preventScroll:true});
    }
    body.querySelectorAll('[data-period]').forEach(b=>b.onclick=()=>{
      view=b.dataset.period;
      redraw(`[data-period="${view}"]`);
    });
    // Stay in the month: the chosen day's entries are listed under it.
    body.querySelectorAll('[data-day]').forEach(b=>b.onclick=()=>{
      selected=b.dataset.day;
      redraw(`.cal-date[data-day="${selected}"]`);
      if (b.classList.contains('cal-more')) body.querySelector('.cal-agenda').scrollIntoView({block:'nearest'});
    });
    for (const [name,direction] of [['prev',-1],['next',1]]) {
      $('cal-'+name).onclick=()=>{
        const next=monthly?changeMonth(selected,direction):shift(selected,direction*(view==='week'?7:1));
        if (Academic.validDay(next)) selected=next;
        redraw('#cal-'+name);
      };
    }
    $('cal-today').onclick=()=>{ selected=today; redraw('#cal-today'); };
    $('cal-date').onchange=e=>{
      if (Academic.validDay(e.target.value)) selected=e.target.value;
      redraw('#cal-date');
    };
    $('cal-provider').onchange=e=>{ source=e.target.value; redraw('#cal-provider'); };
    $('cal-course').onchange=e=>{ course=e.target.value; redraw('#cal-course'); };
    body.querySelectorAll('[data-entry]').forEach(b=>b.onclick=()=>{
      const event=records[b.dataset.entry];
      if (event.publicSources) {
        SchoolCalendars.show(event);
      } else if (event.provider==='outlook') {
        OutlookCalendar.show(event);
      } else if (event.kind==='deadline') {
        const row=data.assignments.find(a=>a.key===event.assignmentKey);
        if (row) openAssignment(row.id);
      } else if (event.capabilities.edit) {
        Workspace.edit('event',data.events.find(e=>e.id===event.id));
      }
    });
  }
  return {render};
})();
