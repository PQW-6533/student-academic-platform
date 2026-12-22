import {create,date,base,clock,stamp,now,text,period,notify,scenarioChange,event} from './scenario.js';
import {generate,accept,move,finish,summary,issues,conflicts,remaining,overlaps,busy} from './planner.js';
import {scriptedProvider as coach,recordsProvider,officeProvider,questions,historyLabels,scenarioKinds,updateDetail} from './providers.js';
import {read,write} from './files.js';

const $=id=>document.getElementById(id);
const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const t=(en,zh)=>text(s,en,zh);
let s=create(),view='home',selected=null,dayOnly=false,chat=[],tour=-1,preview=[],timer;
const days=Array.from({length:7},(_,i)=>date(i));
const labels=()=>({
  home:t('Overview','总览'),work:t('Assignments','作业'),plan:t('Study planner','学习计划'),
  calendar:t('Calendar','日历'),grades:t('Grade lab','成绩模拟'),records:t('PowerSchool','PowerSchool 成绩'),
  ask:t('Ask AI','询问 AI'),news:t('Updates','通知'),task:t('Task details','任务详情')
});
const btn=(action,title,id='',style='')=>`<button type="button" data-act="${action}" data-id="${esc(id)}" class="${style || 'btn btn-ghost'}">${esc(title)}</button>`;
const link=a=>btn('task',a.title,a.id,'link');
const tag=(name,style='')=>`<span class="tag ${style}">${esc(name)}</span>`;
const panel=(title,html)=>`<section class="card panel"><h2>${esc(title)}</h2>${html}</section>`;
const row=(title,sub,side='')=>`<div class="row"><div>${title}<div class="sub">${esc(sub)}</div></div>${side}</div>`;
const empty=()=>`<p class="sub">${t('Nothing here yet.','暂无内容。')}</p>`;
const course=a=>s.courses[a.course]?.name || t('Personal','个人');
const status=a=>a.done?tag(t('Done','已完成'),'ok'):a.status==='Excused'?tag(t('Excused','豁免')):
  a.dueAt<now(s)?tag(t('Overdue','已逾期'),'warn'):tag(remaining(s,a)+' min');
const recentTask=a=>a.status!=='Excused' && a.dueAt<now(s) && a.dueAt>now(s)-14*86400000;
function taskRow(a,priority=false) {
  return `<article class="task-card course-${a.course} ${a.done?'is-done':''}">
    <div class="task-top">
      <span class="check-circle ${a.done?'checked':''}" aria-hidden="true">${a.done?'✓':''}</span>
      ${btn('task',a.title,a.id,'task-title')}
      ${priority?tag('P'+a.priority):''}${status(a)}
    </div>
    <div class="task-meta"><span><span class="course-dot"></span> ${esc(course(a))}</span> · ${esc(a.type)} · ${stamp(a.dueAt)}</div>
  </article>`;
}
const tasks=(items,priority=false)=>items.length?`<div class="assignment-list compact">${items.map(a=>taskRow(a,priority)).join('')}</div>`:empty();
const task=id=>s.tasks.find(a=>a.id===id);
const ai=t=>`<div class="kicker">✦ ${t}</div>`;
const simulation=()=>t('Scripted AI · Simulation','脚本 AI · 模拟');
const route=(key,id='')=>btn(key,labels()[key],id);
const dayLabel=d=>new Date(d).toLocaleDateString(s.zh?'zh-CN':'en-US',{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'});
const range=e=>e.allDay?e.startAt+' – '+Academic.advance(e.endAt,-1):stamp(e.startAt)+' – '+stamp(e.endAt).slice(11);
const asMinutes=v=>v?Number(v.slice(0,2))*60+Number(v.slice(3)):NaN;
const clockField=(id,value)=>`<input aria-label="${id}" type="time" id="${id}" value="${clock(value)}" required>`;
function message(value) {
  $('message').textContent=value;
  clearTimeout(timer);
  timer=setTimeout(()=>$('message').textContent='',4200);
}
function reveal(id) {
  const el=$(id);
  if(!el) return;
  el.focus({preventScroll:true});
  el.scrollIntoView({block:'start',behavior:'instant'});
}
function presenter() {
  const actions=[t('Move project deadline','项目提前截止'),t('Post homework','发布作业'),t('Update Algebra II score','更新代数成绩'),t('Add Outlook meeting','添加会议')];
  return `<details id="presenter" ${s.presenter?'open':''}><summary>${t('Presenter controls','演示控制')} · ${dayLabel(s.today)}</summary><div class="line"><div class="tools">
    <label>${t('Clock','演示时间')} <select id="today">${days.map(d=>`<option value="${d}" ${d===s.today?'selected':''}>${dayLabel(d)}</option>`).join('')}</select></label>
    <small>15:15 · Detroit · 2026</small></div>
    ${s.step===0?btn('story',t('Apply all four changes','应用全部四项变更'),'','btn btn-primary'):''}
    ${actions[s.step]?btn('change','＋ '+actions[s.step],s.step):tag(t('All changes applied','全部变更已应用'),'ok')}</div></details>`;
}
// Use the dashboard's navigation and controls without loading its account bootstrap.
const icons={
  home:'<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  work:'<path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
  grades:'<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/>',
  plan:'<path d="M8 5h-4v16h16V5h-4M8 3h8v4H8zM8 12l2 2 5-5M8 18h8"/>',
  ask:'<path d="m10 3 2.6 6.4L19 12l-6.4 2.6L10 21l-2.6-6.4L1 12l6.4-2.6ZM19 2v6m-3-3h6"/>',
  news:'<path d="M4 17h16l-2-4V9a6 6 0 0 0-12 0v4zM10 21h4"/>',
  records:'<path d="M3 20h18M6 16V9m6 7V4m6 12v-5"/>',
  light:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
  system:'<rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/>',
  dark:'<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>',
  tour:'<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
  clock:'<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>'
};
const icon=key=>`<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${icons[key]}</svg>`;
const systemTheme=matchMedia('(prefers-color-scheme: dark)');
function applyTheme(){
  const mode=s.theme || 'light';
  document.documentElement.dataset.theme=mode==='system'?(systemTheme.matches?'dark':'light'):mode;
}
systemTheme.addEventListener('change',applyTheme);
function header() {
  const unread=s.history.filter(h=>h.unread).length;
  const names=labels();
  const nav=key=>{
    const current=key===view || (view==='task' && key==='work');
    return `<button class="nav-btn${current?' active':''}" data-act="${key}" ${current?'aria-current="page"':''}>
      ${icon(key)}<span>${names[key]}${key==='news' && unread?' · '+unread:''}</span></button>`;
  };
  const modes={light:t('Light','浅色'),system:t('System','系统'),dark:t('Dark','深色')};
  $('top').innerHTML=`<div class="topbar-inner">
    <a class="brand" href="index.html" aria-label="${t('Home','主页')}" title="${t('Home','主页')}">
      <div class="brand-mark" aria-hidden="true">
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/></svg>
        </div>
      <span class="brand-text"><span class="brand-title">Student Academic Platform</span>
      <span class="brand-sub">${t('Troy School District · Demo','特洛伊学区 · 演示')}</span></span>
    </a>
    <nav class="nav-pills" aria-label="${t('Main navigation','主导航')}">${['home','work','plan','calendar','grades'].map(nav).join('')}</nav>
    <div class="topbar-actions">
      <button class="icon-btn lang-btn" data-act="language" aria-label="${s.zh?'English':'中文'}">${s.zh?'EN':'中'}</button>
      <div class="theme-switch" role="group" aria-label="${t('Theme','主题')}">
        ${Object.entries(modes).map(([key,label])=>{
          const active=key===(s.theme || 'light');
          return `<button class="theme-opt${active?' active':''}" data-act="theme" data-id="${key}" aria-label="${label}" title="${label}" aria-pressed="${active}">${icon(key)}</button>`;
        }).join('')}
      </div>
      <button class="icon-btn" data-act="tour" aria-label="${t('Tour','导览')}" title="${t('Tour','导览')}">${icon('tour')}</button>
      <button class="user-chip" data-act="records" aria-label="${t('Michael’s PowerSchool records','Michael 的 PowerSchool 记录')}"><span class="avatar">M</span><span class="user-name-label">Michael</span></button>
    </div></div>
    <div class="demo-strip"><p class="safety"><b>${t('DEMO','演示')}</b> · ${t('Synthetic data · Simulated integrations · Scripted AI. Do not enter real student information.', '虚构数据 · 模拟服务 · 脚本 AI。请勿输入真实学生信息。')}</p>
    <nav aria-label="${t('Demo tools','演示工具')}">${['records','ask','news'].map(nav).join('')}${btn('reset',t('Reset demo','重置演示'),'','chip')}</nav></div>`;
}
function ring(value,tone) {
  const pct=Math.round(value);
  return `<span class="ring-wrap ${tone}" aria-hidden="true"><svg viewBox="0 0 60 60">
    <circle class="ring-track" cx="30" cy="30" r="24"/>
    <circle class="ring-fill" cx="30" cy="30" r="24" stroke="currentColor" pathLength="100" stroke-dasharray="${pct} 100"/></svg>
    <span class="ring-center num">${pct}%</span></span>`;
}
function metric(action,label,value,foot,graphic=''){
  return `<button class="card card-hover kpi-card" data-act="${action}"><span><span class="kpi-label">${label}</span>
    <span class="kpi-value num">${value}</span><span class="kpi-foot">${foot}</span></span>${graphic}</button>`;
}
function dashboardCard(key,title,body,extra=''){
  return `<section class="card"><div class="card-header"><h2 class="card-title"><span class="card-title-icon">${icon(key)}</span>${title}</h2>${extra}</div>${body}</section>`;
}
function home() {
  const b=coach.brief(s), next=b.next;
  const upcoming=b.tasks.filter(a=>a.dueAt>=now(s)).sort((a,b)=>a.dueAt-b.dueAt);
  const soon=upcoming[0], due=upcoming.filter(a=>a.dueAt<=now(s)+48*3600000).length;
  const recent=s.tasks.filter(recentTask);
  const completed=recent.filter(a=>a.done).length;
  const grades=s.courses.map(c=>({...c,grade:period(s,c.id).grade})).sort((a,b)=>b.grade-a.grade);
  const average=grades.reduce((sum,c)=>sum+c.grade,0)/grades.length;
  const bars=grades.map(c=>`<button data-act="grades" data-id="${c.id}" class="h-bar-row course-${c.id}">
    <span class="h-bar-label">${esc(c.name)}</span>
    <svg class="h-bar-track" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true"><rect class="h-bar-fill" width="${c.grade}" height="10"/></svg>
    <span class="h-bar-val num">${c.grade.toFixed(1)}%</span></button>`).join('');
  const when=a=>dayLabel(Academic.day(a.dueAt))+' '+stamp(a.dueAt).slice(11);
  const briefing=`<p>${next?esc((b.overdue.includes(next)?t('Overdue · ','逾期 · '):t('Start with ','先做 '))+next.title+' · '+remaining(s,next)+' min. '):t('You’re caught up. ','任务已完成。')}
    ${soon && soon!==next && soon!==b.assessment?esc(soon.title+t(' due ',' 截止于 ')+when(soon)+'. '):''}
    ${b.assessment?esc(t('Prepare for ','准备 ')+b.assessment.title+' · '+when(b.assessment)):''}</p>`;
  const commitments=b.commitments.slice(0,3).map(e=>`<p><b class="num">${stamp(e.startAt).slice(11)}</b> · ${esc(e.title)}</p>`).join('');
  return `<div class="hero">
    <div class="greeting-row"><div><h1 class="greeting-title">${t('Good afternoon, Michael.','下午好，Michael。')}</h1>
      <p class="greeting-sub">${t('Troy High School · Grade 11','特洛伊高中 · 11 年级')} · ${grades.length} ${t('classes','门课程')} · ${dayLabel(s.today)} · 15:15 Detroit
      <span class="badge-soft badge-coral">${b.overdue.length} ${t('overdue','逾期')}</span></p></div>
      <div class="quick-actions">${btn('ask',labels().ask,'','btn btn-ghost')}${btn('plan',t('Build my study plan →','制定学习计划 →'),'','btn btn-primary')}</div>
    </div>
    <div class="stats kpi-grid">
      ${metric('grades',t('Average grade','平均成绩'),average.toFixed(1)+'%',t('Unweighted','未加权'),ring(average,'average'))}
      ${metric('open-work',t('To do','待完成'),b.tasks.length,b.minutes+' min · '+due+t(' due in 48h',' 项 48 小时内截止'))}
      ${metric('recent',t('Past 14 days','过去 14 天'),completed+'/'+recent.length,t('Completed','已完成'),recent.length?ring(100*completed/recent.length,'average'):'')}
      <button class="card card-hover kpi-card" data-act="${soon?'task':'open-work'}" data-id="${esc(soon?.id || '')}">
        <span><span class="kpi-label">${t('Next due','最近截止')}</span>
          <b>${soon?esc(soon.title):t('No upcoming deadlines','暂无即将截止的任务')}</b>
          ${soon?`<span class="kpi-foot">${when(soon)}</span>`:''}</span>
      </button>
    </div>
    <div class="dash-grid briefing">
      ${dashboardCard('ask',t('Daily briefing','每日简报'),briefing,ai(simulation()))}
      ${dashboardCard('calendar',t('Today’s commitments','今日安排'),commitments || t('No more timed appointments.','暂无其他定时日程。'),btn('calendar',labels().calendar,'','chip'))}
    </div></div>
    <div class="dash-grid"><div>
      ${dashboardCard('clock',t('Upcoming & overdue','即将截止与逾期'),tasks(b.tasks.slice(0,5)),btn('open-work',t('See all →','查看全部 →'),'','chip'))}
    </div><div>
      ${dashboardCard('grades',t('Grades by course','各科成绩'),`<div class="h-bars">${bars}</div>`,tag(t('Average ','平均 ')+average.toFixed(1)+'%'))}
      ${dashboardCard('news',t('Watch list','重点'),row(btn('grades',s.courses[b.risk.id].name,b.risk.id,'link'),t('Lowest current grade. Try a what-if score.','当前最低成绩，试试模拟分数。'),tag(b.risk.grade.toFixed(1)+'%','warn'))+
        row(route('calendar'),b.conflicts.length || issues(s).size?t('Review your schedule and regenerate affected sessions.','检查日程并重新生成受影响的时段。'):t('No overlap in known events. Verify your availability.','已知日程无冲突，请确认空闲时间。'))+
        row(route('news'),esc(historyText(s.history[0]))))}
      ${panel(t('Today’s calendar','今日日程'),agenda(s.today))}</div></div>`;
}
function options(items,current) {
  return items.map(([key,title])=>`<option value="${esc(key)}" ${String(key)===String(current)?'selected':''}>${esc(title)}</option>`).join('');
}
function tabs(action,items,active) {
  return `<div class="tools tabs">${items.map(([key,title])=>`<button class="chip ${key===active?'active':''}" data-act="${action}" data-id="${key}" aria-pressed="${key===active}">${esc(title)}</button>`).join('')}</div>`;
}
function workResults() {
  const f=s.filters;
  const open=a=>!a.done && a.status!=='Excused';
  const matches={open,recent:recentTask,late:a=>open(a)&&a.dueAt<now(s),upcoming:a=>open(a)&&a.dueAt>=now(s),
    tomorrow:a=>open(a)&&Academic.day(a.dueAt)===Academic.advance(s.today,1),history:a=>!open(a)};
  const sort={deadline:(a,b)=>(a.dueAt-b.dueAt)*(['history','recent'].includes(f.tab)?-1:1),
    priority:(a,b)=>b.priority-a.priority,minutes:(a,b)=>remaining(s,b)-remaining(s,a),
    course:(a,b)=>course(a).localeCompare(course(b))};
  const list=s.tasks.filter(a=>matches[f.tab](a) && (!f.course || String(a.course)===f.course) &&
    (a.title+' '+course(a)+' '+a.type).toLowerCase().includes(f.search.trim().toLowerCase())).sort(sort[f.sort]);
  return list.length?`<small>${list.length} ${t('results','项')}</small>`+tasks(list,f.sort==='priority'):
    `<p>${t('No matching assignments. Try another search or course.','无匹配结果，请更换关键词或课程。')}</p>`+btn('clear-work',t('Clear filters','清除筛选'));
}
function work() {
  const f=s.filters;
  return `<section class="card panel compact">
    ${tabs('status',[['open',t('Open','待办')],['late',t('Overdue','逾期')],['upcoming',t('Upcoming','即将截止')],['tomorrow',t('Tomorrow','明天')],['recent',t('Past 14 days','过去 14 天')],['history',t('History & excused','历史与豁免')]],f.tab)}
    <div class="tools"><input id="search" type="search" value="${esc(f.search)}" placeholder="${t('Search assignments','搜索作业')}" aria-label="${t('Search','搜索')}">
    <select id="filterCourse" aria-label="${t('Course','课程')}">${options([['',t('All courses','所有课程')],...s.courses.map(c=>[c.id,c.name]),['null',t('Personal','个人')]],f.course)}</select>
    <label>${t('Sort','排序')} <select id="sort">${options([['deadline',t('Deadline','截止日期')],['priority',t('Priority','优先级')],['minutes',t('Workload','工作量')],['course',t('Course','课程')]],f.sort)}</select></label></div>
    <div id="results" aria-live="polite">${workResults()}</div></section>`;
}
function detail() {
  const a=task(selected), c=s.courses[a.course];
  return `<div class="split"><div>${panel(a.title,`<p>${course(a)} · ${a.type} · ${status(a)}</p>
    <p>${a.manual?t('Personal due date','个人截止'):t('Schoology deadline','Schoology 截止')} · ${stamp(a.dueAt)}</p>
    <p>${t('Priority','优先级')} ${a.priority}/3 · ${t('Difficulty','难度')} ${a.difficulty}/3 · ${a.minutes} min</p>
    <p>${a.status?esc(a.status):''} ${a.grade!=null?a.grade+' / '+a.max:''}</p>
    <div class="tools">${a.status!=='Excused' && a.grade==null?btn('done',a.done?t('Reopen personal work','重新打开'):t('Mark personally done','个人标记完成'),a.id,'btn btn-primary'):''}
    ${c?route('grades',c.id):''}${route('plan')}</div>
    <p class="sub">${t('Personal progress never submits schoolwork.','个人进度不会提交作业。')}</p>`)}
    ${c?panel(t('Teacher materials','教师资料'),`<p>${c.teacher} · ${c.unit}</p><details><summary>📎 ${c.unit}.txt</summary><p>${esc(c.guide)}</p>${btn('download',t('Download sample','下载示例'),c.id)}</details>`):''}</div>
    ${panel(t('Microsoft 365 · simulation','Microsoft 365 · 模拟'),`<div class="tools">${btn('word',t('Create Word document','创建 Word 文档'))}
    <select id="drive" aria-label="OneDrive">${officeProvider.files.map((f,i)=>`<option value="${i}">${esc(f)}</option>`).join('')}</select>
    ${btn('link',t('Link from OneDrive','关联 OneDrive 文件'))}</div>
    ${a.documents.map((d,i)=>d.html?`<div class="doc-link"><h3>📄 ${esc(d.title)}</h3><p class="sub">${esc(t(...d.summary))}</p>
      <div class="tools"><a class="btn btn-primary" href="${esc(d.file)}" download>${t('Open in Word (.docx)','在 Word 中打开 (.docx)')}</a>
      <small>${t('Edit the page below; changes stay in this tab until reset.','可直接编辑下方文档；修改保留到重置。')}</small></div>
      <article class="word-page" contenteditable="true" spellcheck="true" aria-label="${esc(d.title)}" data-docpage="${i}">${d.html}</article></div>`:
      `<h3>${esc(d.title)}</h3><textarea aria-label="${esc(d.title)}" maxlength="4000" data-doc="${i}">${esc(d.body)}</textarea>`).join('')}
    <small>${t('Mock drafts stay in this tab until reset or reload.','模拟草稿仅保留到重置或刷新。')}</small>`)}</div>`;
}
function grades() {
  const c=s.courses[s.gradeCourse], p=period(s,c.id);
  const ranked=s.courses.map(x=>({...x,grade:period(s,x.id).grade})).sort((a,b)=>b.grade-a.grade);
  return `<div class="split"><section class="card panel"><label>${t('Course','课程')}
    <select id="courseGrade">${options(ranked.map(x=>[x.id,x.name+' · '+x.grade.toFixed(1)+'%']),c.id)}</select></label>
    <div id="lab"></div></section>
    <div>${panel(t('Schoology • Q1','Schoology • 第一季度'),ranked.map(x=>row(btn('grades',x.name,x.id,'link'),x.teacher,tag(x.grade.toFixed(1)+'%'))).join(''))}
    <details class="card panel"><summary>${c.name} · ${t('Official scores','官方成绩')}</summary>
    ${p.items.map(a=>row(link(a),a.category,a.grade==null?status(a):tag(a.grade+'/'+a.max))).join('')}</details></div></div>`;
}
function records() {
  const data=recordsProvider.read(s);
  const names={late:t('Tardy','迟到'),absent:t('Absent','缺席'),present:t('Present','出勤')};
  return `<p>${t('Simulated official records • Q1, 2026. Whole-number grades from the same course data.','模拟官方记录 • 2026 年第一季度。课程成绩四舍五入。')}</p>
    <div class="split">${panel(t('Last Monday → current grade','上周一 → 当前成绩'),data.grades.map(g=>row(btn('grades',s.courses[g.id].name,g.id,'link'),g.period,tag(g.progress.toFixed(1)+'% → '+g.current+'%'))).join(''))}
    ${panel(t('Attendance • last 15 school days','出勤 • 过去 15 个上课日'),Object.entries(names).map(([key,name])=>row(name,'',tag(data.attendance.filter(a=>a.status===key).length))).join('')+
      `<details><summary>${t('Attendance history','出勤历史')}</summary>`+data.attendance.reverse().map(a=>row(a.day,'',tag(names[a.status],a.status==='present'?'ok':'warn'))).join('')+'</details>')}</div>`;
}
function session(e,problem) {
  const start=stamp(e.startAt), length=(e.endAt-e.startAt)/60000;
  return `<div class="block" id="slot-${esc(e.id)}" tabindex="-1">${problem?tag(({deadline:t('After deadline','超过截止时间'),overlap:t('Overlap','冲突'),past:t('Missed block','错过的时段')})[problem],'warn'):''}${link(task(e.task))}<p>${range(e)} · ${length} min</p>
    ${e.completed?tag(t('Completed','已完成'),'ok'):`<div class="tools">${s.draft?'':btn('finish',t('Complete block','完成时段'),e.id)}
      <details><summary>${t('Edit time','调整时间')}</summary>
        <form data-move="${esc(e.id)}"><label>${t('Date','日期')}<input name="day" type="date" value="${start.slice(0,10)}" min="${base}" max="${date(6)}" required></label>
        <label>${t('Start','开始')}<input type="time" name="start" value="${start.slice(11)}" required></label>
        <label>min<input type="number" name="length" min="1" max="180" value="${length}" required></label>
        <button>${t('Save time','保存时间')}</button></form></details></div>`}</div>`;
}
// Compare the proposed times with the still-accepted calendar.
function reviewPlan() {
  const invalid=issues(s);
  const rows=[];
  const shown=new Set();
  for(const [slot,reason] of invalid) {
    if(reason==='deadline' && shown.has(slot.task)) continue;
    const affected=reason==='deadline'?[...invalid].filter(([e,r])=>r===reason && e.task===slot.task).map(([e])=>range(e)):[range(slot)];
    if(reason==='deadline') shown.add(slot.task);
    const a=task(slot.task);
    const collision=s.events.find(e=>overlaps(slot,busy(e)));
    const why=reason==='deadline'?t('Due ','截止 ')+stamp(a.dueAt):
      reason==='past'?t('Missed block','错过的时段'):collision?.title || t('Overlap','冲突');
    const proposed=s.draft?.slots.filter(e=>e.task===slot.task);
    const revised=proposed?.length?(proposed.length===1?range(proposed[0]):t('Last block ends ','最后时段结束于 ')+stamp(proposed.at(-1).endAt)):'';
    rows.push(`<li>${link(a)} · ${esc(why)}<br>${affected.join(' / ')} ${revised?'→ '+revised:''}</li>`);
  }
  for(const h of s.history.filter(h=>h.kind==='posted')) {
    const a=task(h.id);
    if(a.done || s.sessions.some(e=>e.task===a.id && !e.completed)) continue;
    const slot=(s.draft?.slots ?? s.sessions).find(e=>e.task===a.id);
    if(!slot || s.draft) rows.push(`<li>${t('New','新增')} · ${link(a)} · ${slot?range(slot):remaining(s,a)+' min'}</li>`);
  }
  if(!rows.length) return '';
  return `<section class="card panel review" id="review" tabindex="-1"><h2>${s.draft?t('Proposed changes','建议调整'):t('Review your week','检查本周计划')}</h2>
    <ul>${rows.join('')}</ul></section>`;
}
function plan() {
  const p=s.availability || s.draft?.prefs || s.prefs;
  const report=summary(s);
  const slots=[...(s.draft?.slots ?? s.sessions)].sort((a,b)=>a.startAt-b.startAt);
  const review=reviewPlan();
  const visible=slots.filter(e=>!dayOnly || Academic.day(e.startAt)===s.today);
  return `${ai(simulation())}<div class="split"><div>${panel(t('When can you study?','何时学习？'),`<form id="generate"><p id="validation" role="alert" tabindex="-1"></p>
    <div class="tools">${days.map((d,i)=>`<label><input type="checkbox" name="day" value="${i}" ${p.days.includes(i)?'checked':''}>${dayLabel(d)}</label>`).join('')}</div>
    <div class="line"><label>${t('From','从')}${clockField('start',p.start)}</label><label>${t('Until','到')}${clockField('end',p.end)}</label>
    <label>${t('Break (min)','休息（分钟）')}<input type="number" id="rest" min="0" max="60" required value="${p.rest}"></label></div>
    <p class="sub">${t('Detroit time · We work around appointments and plan catch-up for late work. Check your hours against the school calendar. District coverage is incomplete.','请确认底特律可用时间。学区信息不完整。平日16点后，半天课13点后；避开已有日程，逾期仅作补做。')}</p>
    <button class="btn btn-primary">${s.sessions.length?t('Preview updated week','预览调整后的计划'):t('Confirm availability & generate','确认时间并生成计划')}</button></form>`)}
    ${review}
    <details><summary>${t("Busy times","占用时间")}</summary>${panel(t('Constraints','时间限制'),`<p>${t('Generated blocks last up to 35 minutes for hard tasks and 45 for other work.','自动安排的高难度任务每次最多35分钟，其他最多45分钟。')}</p>`+
      s.events.filter(e=>days.includes(Academic.day(e.startAt))).map(e=>row(esc(e.title),range(e))).join('')+route('calendar'))}</details></div>
    <section class="card panel" id="preview" tabindex="-1">
      <h2>${s.draft?t('Week preview ready','本周预览已生成'):s.sessions.length?t('Accepted sessions','已接受的时段'):t('Your week','本周计划')}</h2>
      <div class="metrics" role="status">
        <span>${t('Scheduled','已安排')}<b>${report.total} min</b></span>
        <span>${t('Unscheduled','未安排')}<b>${report.left} min</b></span>
        <span>${t('Sessions','时段')}<b>${report.count}</b></span>
      </div>
      ${report.invalid.size?tag(t('Conflict detected • edit or regenerate','检测到冲突，请调整或重新生成'),'warn'):''}
      ${s.draft?`<p class="sub">${report.count?t('Review or edit times. Accept to replace unfinished blocks only.','请检查或修改时间。接受后仅替换未完成的时段。'):report.left?t('No time fits. Select more days or extend your hours before the deadlines.','没有合适时间。请增加天数或延长截止前的可用时间。'):t('All work is complete.','任务已完成。')}</p>
        <div class="tools"><button class="btn btn-primary" data-act="accept" ${report.count?'':'disabled'}>${t('Accept week','接受整周计划')}</button>
        ${btn('reject',t('Reject','拒绝'))}
        ${review?btn('compare',t('Compare','对比'),'','compare'):''}</div>`:''}
      ${slots.length?`<div class="line">${btn('toggle',dayOnly?t('Show week','查看整周'):t('Today only','仅今天'))}${route('calendar')}</div>`:''}
      ${report.left && slots.length?`<details><summary>${t('Work without a slot','未安排的任务')} (${report.missing.length})</summary>${report.missing.map(u=>row(link(task(u.id)),'',tag(u.minutes+' min','warn'))).join('')}</details>`:''}
      ${visible.map(e=>session(e,report.invalid.get(e))).join('') ||
        (dayOnly?t('No sessions today. Show the week for other days.','今天没有时段，请查看整周。'):s.draft?'':t('Confirm when you can study to preview a plan.','确认可用时间后预览计划。'))}
    </section></div>`;
}
function calendarItems() {
  const deadlines=Academic.calendar({assignments:s.tasks.filter(a=>a.status!=='Excused'),events:[],courses:[]});
  return [...deadlines,...s.events,...s.sessions];
}
function eventKind(e) {
  return e.kind==='deadline'?'deadline':e.task?'study':'event';
}
function eventLabels() {
  return {deadline:t('Deadline','截止'),study:t('Study','学习'),event:t('Appointment','日程')};
}
function calendarRange() {
  const day=s.from || s.today;
  const mode=s.mode || 'month';
  const first=mode==='day'?day:mode==='month'?day.slice(0,8)+'01':
    Academic.advance(day,-((new Date(day).getUTCDay()+6)%7));
  const count=mode==='day'?1:mode==='week'?7:new Date(Date.UTC(+day.slice(0,4),+day.slice(5,7),0)).getUTCDate();
  return {day,mode,first,count,end:Academic.advance(first,count)};
}
function filteredItems() {
  return calendarItems().filter(e=>(!s.source || e.provider===s.source) && (!s.kind || eventKind(e)===s.kind));
}
function onDate(items,day) {
  return items.filter(e=>{
    const span=Academic.span(e,Academic.schoolZone);
    return span.first<=day && span.last>=day;
  }).sort((a,b)=>Number(b.allDay)-Number(a.allDay)||a.startAt-b.startAt);
}
function schoolLabel(day) {
  const school=SchoolDays.resolve(day);
  return school.conflict?t('Conflicting notices','通知冲突'):school.status==='half'?t('Half day','半天课'):
    school.status==='closed'?t('No school','不上课'):'';
}
function agenda(day,items=calendarItems()) {
  const list=onDate(items,day);
  const label=schoolLabel(day);
  const invalid=issues(s),conflict=conflicts(s);
  return (label?tag(label+' · TSD'):'')+(list.map(e=>{
    const kind=eventKind(e);
    const when=e.allDay?t('All day','全天'):kind==='deadline' || e.point?stamp(e.startAt).slice(11):range(e);
    return `<div class="block ${kind}"><small>${eventLabels()[kind]} · ${esc(when)} · ${esc(e.provider)}</small><br>
      ${kind==='deadline'?link(task(e.assignmentKey)):e.task?btn('session',e.title,e.id,'link'):esc(e.title)}
      ${e.repeats?t(' ↻ Recurring',' ↻ 重复'):''} ${e.completed?' ✓':''}
      ${invalid.has(e)?tag(t('Review time','检查时间'),'warn'):conflict.includes(e)?tag(t('Overlap','冲突'),'warn'):''}</div>`;
  }).join('') || `<p>${t('No matching events on this date.','当天无匹配日程。')}</p>`);
}
function calendar() {
  const {day,mode,first,count}=calendarRange(),items=filteredItems();
  const week=days.map(d=>new Date(d).toLocaleDateString(s.zh?'zh-CN':'en-US',{weekday:'short',timeZone:'UTC'}));
  const offset=(new Date(first).getUTCDay()+6)%7;
  const cells=Array.from({length:count},(_,i)=>{
    const d=Academic.advance(first,i), entries=onDate(items,d),label=schoolLabel(d);
    const markers=[...new Set(entries.map(eventKind))].map(k=>`<i class="${k}"></i>`).join('');
    return `<button data-act="day" data-id="${d}" aria-pressed="${day===d}"
      aria-label="${dayLabel(d)} · ${label} · ${entries.length} ${t('events','项')}" title="${label || dayLabel(d)}">
      ${+d.slice(-2)}${label?'*':''}<span>${markers}</span></button>`;
  });
  return `<section class="card panel calendar"><div>
    ${tabs('mode',[['month',t('Month','月')],['week',t('Week','周')],['day',t('Day','日')]],mode)}
    <div class="tools">
      <select id="source" aria-label="${t('Provider','来源')}">${options([['',t('All providers','全部来源')],['schoology','Schoology'],['outlook','Outlook'],['personal',t('Personal','个人')],['ical','iCalendar']],s.source)}</select>
      <select id="kind" aria-label="${t('Event type','日程类型')}">${options([['',t('All types','全部类型')],...Object.entries(eventLabels())],s.kind)}</select>
    </div>
    <div class="line"><div class="tools">
      <button data-act="prev" aria-label="${t('Previous','上一页')}">‹</button>
      <input aria-label="${t('Selected date','选中日期')}" id="from" type="date" min="2026-01-01" max="2030-12-31" value="${day}">
      <button data-act="next" aria-label="${t('Next','下一页')}">›</button>
    </div>${btn('current',t('Today','今天'))}</div>
    ${mode!=='day'?`<div class="dates">${week.map(w=>`<small>${w}</small>`).join('')}${'<span></span>'.repeat(offset)}${cells.join('')}</div>
    <div class="tools legend">${Object.entries(eventLabels()).map(([k,label])=>`<small><i class="${k}"></i> ${label}</small>`).join('')}
      <small>* ${t('Half day or closure','半天课或假日')}</small></div>`:''}
    </div><div class="agenda"><h2>${dayLabel(day)}</h2>${agenda(day,items)}</div>
    <p class="sub">${t('Detroit time • TSD print revision 2026-06-29. No live updates. Unmarked dates are unverified.','底特律时间 • 学区印刷版 2026-06-29。无实时更新，未标记日期未核实。')}</p>
    </section>
    ${panel(t('Personal event','个人日程'),`<form class="tools" id="personal">
      <input type="text" name="title" maxlength="100" required placeholder="${t('Event name','名称')}" aria-label="${t('Event name','名称')}">
      <label>${t('Date','日期')}<input name="day" type="date" value="${s.today}" min="2026-01-01" max="2030-12-24" required></label>
      <label>${t('Start','开始')}<input type="time" name="start" value="19:00" required></label>
      <label>min<input name="length" type="number" min="1" max="480" value="30" required></label>
      <button>${t('Add event','添加')}</button></form>`)}
    ${panel(t('Calendar files · local only','日历文件 · 仅本地'),`<p>${t('Use synthetic .ics samples only. Single events with explicit dates, up to 128 KB. Imported titles and times stay in memory.','请仅用虚构 .ics 文件。限有明确日期的非重复事件，最大128 KB。仅在内存保存标题和时间。')}</p>
      <div class="tools"><input id="file" type="file" accept=".ics" aria-label="iCalendar">
      <label><input id="mask" type="checkbox" checked>${t('Hide titles','隐藏标题')}</label>
      ${btn('export',t('Export filtered period (.ics)','导出筛选时段 (.ics)'))}</div>
      ${preview.length?preview.map((e,i)=>`<div><label><input type="checkbox" checked data-import="${i}">${esc(e.title)} · ${range(e)}</label></div>`).join('')+btn('import',t('Import selected','导入选中项')):''}`)}`;
}
function historyText(h) {
  return [t(...historyLabels[h.kind]),updateDetail(s,h)].filter(Boolean).join(' · ');
}
function news() {
  const changes=s.history.filter(h=>scenarioKinds.includes(h.kind));
  const invalid=issues(s);
  const collisions=[...invalid].filter(([,reason])=>reason==='overlap').map(([e])=>e.title);
  const highlights=changes.length?`<section class="card panel compact changes"><h2>${t('This week’s changes','本周变更')}</h2>
    ${changes.map(h=>row(btn('notice',t(...historyLabels[h.kind]),s.history.indexOf(h),'link'),esc(updateDetail(s,h)))).join('')}
    <div class="tools">${collisions.length?tag(t('Schedule conflict','日程冲突')+' · '+esc(collisions.join(', ')),'warn'):''}
    ${invalid.size?tag(invalid.size+t(' blocks need review',' 个时段需检查'),'warn'):''}
    ${route('plan')}<small>${t('Local demo history only','仅本地演示记录')}</small></div></section>`:'';
  const unread=s.history.filter(h=>h.unread);
  const list=read=>s.history.map((h,i)=>h.unread!==read?
    row(btn('notice',t(...historyLabels[h.kind]),i,'link'),
      esc(updateDetail(s,h)),tag(stamp(h.at),h.unread?'ok':'')):'').join('');
  const history=panel(t('Unread','未读')+' · '+unread.length,
    (unread.length?btn('read',t('Mark all read','全部已读'))+list(false):t('You’re up to date.','已全部阅读。'))+
    `<details ${unread.length?'':'open'}><summary>${t('Earlier updates','已读通知')} · ${s.history.length-unread.length}</summary>${list(true) || empty()}</details>`);
  return changes.length?highlights+`<details><summary>${t('Full history','全部记录')} · ${unread.length} ${t('unread','未读')}</summary>${history}</details>`:history;
}
function ask() {
  return `<section class="card panel chat">${ai(simulation())}
    <details ${chat.length?'':'open'}><summary>${t('Suggested questions','建议问题')}</summary>
      <div class="tools">${questions.map((q,i)=>btn('question',t(...q),i)).join('')}</div></details>
    <div role="log" id="conversation" aria-label="${t('Conversation','对话')}" tabindex="0">
      ${chat.map(({input,response,at},i)=>`<div class="bubble">${esc(input)}</div>
        <article><small>${esc(at)} · ${simulation()}</small>
        <h3>${esc(response.heading)}</h3>
        ${response.message.split(' • ').map(part=>`<p>${esc(part)}</p>`).join('')}
        ${response.route?btn('follow',t('Open ','打开')+(labels()[response.route] || labels().plan)+' →',i):''}</article>`).join('')}
    </div>
    <form id="question" class="tools"><input type="text" aria-label="${t('Question','问题')}" name="input" value="${esc(s.input || '')}" placeholder="${t('Ask about your week…','询问本周安排…')}" maxlength="250" required>
    <button class="btn btn-primary">${t('Send','发送')}</button></form></section>`;
}
const screens={home,work,task:detail,grades,plan,calendar,ask,records,news};
const stops=['home','work','grades','records','plan','calendar','ask','news'];
function render(navigate=false) {
  s.filters??={search:'',tab:'open',course:'',sort:'deadline'};
  s.gradeCourse??=0;
  document.documentElement.lang=s.zh?'zh-CN':'en';
  const focused=document.activeElement;
  header();
  const guide=tour<0?'':`<div class="block line">${tour+1}/${stops.length} · ${
    [t('Review your briefing','查看简报'),t('Open a task and link a document','打开任务并关联文档'),
      t('Try a 95 on the physics test','试试物理考95分'),t('Compare grades and attendance','比较成绩与出勤'),
      t('Generate and accept a plan','生成并接受计划'),t('Find study sessions and half days','查看学习时段和半天课'),
      t('Ask about tomorrow','询问明天安排'),t('Trigger a change above','触发变更')][tour]}
    <div>${btn('step',tour===stops.length-1?t('Finish','结束'):t('Next →','下一步 →'))}${btn('exit',t('Exit','退出'))}</div></div>`;
  $('content').innerHTML=presenter()+guide+(view==='home'?'':`<h1>${labels()[view]}</h1>`)+screens[view]();
  const presenterNode=$('presenter');
  presenterNode.ontoggle=()=>{if(presenterNode.isConnected) s.presenter=presenterNode.open;};
  if(view==='grades') {
    GradeLab.mount($('lab'),[period(s,s.gradeCourse)],s.zh?'zh':'en',s.courses[s.gradeCourse],s.focusGrade);
    s.focusGrade=null;
  }
  if(view==='ask') {
    const log=$('conversation');
    log.scrollTop=log.scrollHeight;
  }
  if(view==='task' && s.drive!=null) $('drive').value=s.drive;
  if(view==='calendar' && s.personal) {
    for(const [key,v] of Object.entries(s.personal)) $('personal').elements.namedItem(key).value=v;
  }
  if(navigate) {
    message('');
    $('content').focus({preventScroll:true});
    window.scrollTo({top:0,behavior:'instant'});
    if(view==='ask') $('question').scrollIntoView({block:'nearest',behavior:'instant'});
  }
  else if(focused?.dataset.act) {
    const match=[...document.querySelectorAll('[data-act]')].find(b=>
      b.dataset.act===focused.dataset.act && b.dataset.id===focused.dataset.id);
    (match || $('content')).focus({preventScroll:true});
  }
}
function go(key,id='') {
  if(key==='grades' && id!=='') {
    s.gradeCourse=+id;
    if(view==='task' && task(selected)?.course===+id) s.focusGrade=selected;
  }
  view=key;
  selected=id;
  render(true);
}
function save(name,content,type) {
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([content],{type}));
  a.download=name;
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
function respond(input) {
  const response=coach.answer(s,input);
  response.heading=({session:t('Study block','学习时段'),task:t('Your next step','下一步'),grades:t('Grade projection','成绩预测'),
    work:t('Tomorrow’s work','明天的作业'),plan:t('Study plan','学习计划'),calendar:t('Check your calendar','查看日历'),news:t('Recent changes','最近变更')})[response.route] || t('Demo limits','演示范围');
  chat.push({input,response,at:stamp(now(s))});
  chat=chat.slice(-12);
  s.input='';
  render();
  $('question').elements.namedItem('input').focus({preventScroll:true});
  $('question').scrollIntoView({block:'nearest',behavior:'instant'});
}
function rejectConflict() {
  message(t('Check availability, busy times, breaks and deadlines.','请核对空闲时间、日程冲突、休息和截止时间。'));
}
function recordConflicts() {
  const names=[...new Set([...conflicts(s),...issues(s).keys()].map(e=>e.title))];
  const detail=names.join(' / ');
  if(detail && !s.history.some(h=>h.kind==='conflict' && h.detail===detail)) notify(s,'conflict',null,detail);
}
function act(key,id) {
  if(Object.hasOwn(screens,key)) return go(key,id);
  switch(key) {
    case 'open-work':
    case 'recent':
      s.filters={search:'',course:'',sort:'deadline',tab:key==='recent'?'recent':'open'};
      return go('work');
    case 'status':s.filters.tab=id;break;
    case 'clear-work':s.filters=null;break;
    case 'reset':
      if(!confirm(t('Restore the original demo and discard local changes?','恢复初始演示并放弃本地变更？'))) return;
      s=create();chat=[];preview=[];tour=-1;dayOnly=false;
      applyTheme();
      return go('home');
    case 'theme': {
      s.theme=id;
      applyTheme();
      header();
      $('top').querySelector('.theme-opt.active').focus({preventScroll:true});
      return;
    }
    case 'language':s.zh=!s.zh;break;
    case 'tour':tour=0;return go('home');
    case 'step':
      if(++tour<stops.length) return go(stops[tour]);
      tour=-1;break;
    case 'exit':tour=-1;break;
    case 'story':
      if(s.step!==0) return;
      for(let i=0;i<4;i++) scenarioChange(s);
      s.presenter=false;
      recordConflicts();
      return go('news');
    case 'change':
      if(+id!==s.step) return;
      scenarioChange(s);
      recordConflicts();
      message(historyText(s.history[0]));
      break;
    case 'done': {
      const a=task(id);
      if(!a || a.status==='Excused' || a.grade!=null) return;
      a.done=!a.done;
      if(a.done) s.sessions=s.sessions.filter(e=>e.task!==id || e.completed);
      s.draft=null;notify(s,'personal',id);break;
    }
    case 'word':case 'link': {
      const count=task(selected).documents.length;
      officeProvider.link(s,selected,key==='word'?-1:+$('drive').value);
      message(task(selected).documents.length===count?t('Already linked','已关联'):t('Document linked','文档已关联'));
      break;
    }
    case 'download':return save('study-guide.txt',s.courses[id].guide,'text/plain');
    case 'read':s.history.forEach(h=>h.unread=false);break;
    case 'notice': {
      const h=s.history[id];h.unread=false;
      if(h.kind==='conflict' || h.kind==='meeting') {
        const meeting=s.events.find(e=>e.id==='meeting') || issues(s).keys().next().value;
        s.from=meeting?Academic.day(meeting.startAt):s.today;
        s.source=s.kind='';
      }
      return h.id?go('task',h.id):go(h.kind==='accepted'?'plan':'calendar');
    }
    case 'question':return respond(t(...questions[id]));
    case 'follow': {
      const response=chat[id].response;
      if(response.tab) s.filters={search:'',sort:'deadline',course:'',tab:response.tab};
      if(response.assessment) s.focusGrade=response.assessment;
      if(response.day) {s.from=response.day;s.kind=s.source='';}
      if(response.route==='session') {
        const slot=s.sessions.find(e=>e.id===response.id && !e.completed);
        if(!slot) return go('plan');
        act('session',slot.id);
        const edit=$('slot-'+slot.id)?.querySelector('details');
        if(edit) edit.open=true;
        return;
      }
      return go(response.route,response.id);
    }
    case 'compare':return reveal('review');
    case 'toggle':dayOnly=!dayOnly;break;
    case 'reject':s.draft=null;message(t('Preview discarded. Your calendar is unchanged.','已放弃预览，日历未变更。'));break;
    case 'accept':accept(s);s.from=s.today;s.source=s.kind='';message(t('Study blocks added to your calendar','已添加学习时段'));break;
    case 'finish':finish(s,id);message(t('Block completed','时段已完成'));break;
    case 'session':
      dayOnly=false;
      go('plan');
      if(s.draft) reveal('preview');
      else reveal('slot-'+id);
      return;
    case 'mode':s.mode=id;break;
    case 'day':s.from=id;break;
    case 'next':case 'prev': {
      const {first,mode,count}=calendarRange();
      const next=key==='next';
      const d=mode==='month'?Academic.advance(first,next?count:-1).slice(0,8)+'01':Academic.advance(first,next?count:-count);
      if(d>='2026-01-01' && d<='2030-12-31') s.from=d;
      else message(t('Outside the demo calendar.','超出演示范围。'));
      break;
    }
    case 'current':s.from=s.today;break;
    case 'export': {
      const {first:from,end:to}=calendarRange();
      const rows=filteredItems().filter(e=>{
        const span=Academic.span(e,Academic.schoolZone);
        return span.last>=from && span.first<to;
      });
      if(!rows.length) return message(t('No events to export','没有可导出的日程'));
      s.exportIds ??= new Map();
      const output=rows.map(e=>{
        if(!s.exportIds.has(e.id)) s.exportIds.set(e.id,'demo-'+crypto.randomUUID()+'@example.invalid');
        return {...e,exportId:s.exportIds.get(e.id)};
      });
      return save('demo.ics',write(s,output,$('mask').checked),'text/calendar');
    }
    case 'import': {
      const ids=new Set([...s.events.map(e=>e.id),...[...(s.exportIds?.values() || [])].map(uid=>'file:'+uid)]);
      const additions=[];
      for(const input of document.querySelectorAll('[data-import]:checked')) {
        const e=preview[input.dataset.import];
        if(ids.has(e.id)) continue;
        if(s.sessions.some(slot=>overlaps(slot,busy(e)))) return rejectConflict();
        ids.add(e.id);
        additions.push(e);
      }
      if(additions.length) {
        s.source=s.kind='';
        s.from=Academic.day(additions[0].startAt);
        s.events.push(...additions);
        s.draft=null;
      }
      message(t('Imported events','导入日程')+' · '+additions.length);
      preview=[];
      break;
    }
    default:return;
  }
  render();
  if(['accept','toggle','finish'].includes(key)) reveal('preview');
  if(key==='reject') reveal('start');
  if(key==='import') reveal('from');
}
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-act]');
  if(!b) return;
  try { act(b.dataset.act,b.dataset.id || ''); }
  catch { message(t('Action unavailable. Check your selection.','操作失败，请检查选择。')); }
});
document.addEventListener('input',({target:x})=>{
  if(x.form?.id==='question') s.input=x.value;
  if(x.form?.id==='personal') s.personal=Object.fromEntries(new FormData(x.form));
  if(x.id==='search') {s.filters.search=x.value;$('results').innerHTML=workResults();}
  if(x.form?.id==='generate') {
    s.availability=availability();
    if(s.draft) {
      s.draft=null;
      $('review')?.remove();
      $('preview').innerHTML=`<h2 role="status">${t('Hours changed • generate again','时间已更改，请重新生成')}</h2>`;
    }
  }
  if(x.dataset.doc!=null) task(selected).documents[x.dataset.doc].body=x.value;
  if(x.dataset.docpage!=null) task(selected).documents[x.dataset.docpage].html=x.innerHTML;
});
document.addEventListener('change',async({target:x})=>{
  if(x.id==='drive') s.drive=x.value;
  if(x.id==='courseGrade') return go('grades',x.value);
  if(x.id==='filterCourse' || x.id==='sort') {
    s.filters[x.id==='sort'?'sort':'course']=x.value;
    $('results').innerHTML=workResults();
  }
  if(x.id==='today' && days.includes(x.value)) {
    const last=now(s);
    s.today=x.value;s.from=s.today;s.draft=null;
    for(const a of coach.brief(s).tasks) {
      if(last<=a.dueAt && a.dueAt<now(s)) notify(s,'overdue',a.id);
      else if(last+86400000<a.dueAt && a.dueAt<=now(s)+86400000) notify(s,'soon',a.id);
    }
    render();
  }
  if(x.id==='source' || x.id==='kind') {s[x.id]=x.value;render();$(x.id).focus();}
  if(x.id==='from' && x.validity.valid && Academic.validDay(x.value)) {s.from=x.value;render();}
  if(x.id==='file' && x.files.length) {
    const file=x.files[0],owner=s;
    preview=[];
    try {
      if(file.size>131072) throw Error('size');
      const source=await file.text();
      if(owner!==s || !x.isConnected || x.files[0]!==file) return;
      preview=read(source);
      render();
      reveal('file');
    } catch {
      if(owner===s && x.isConnected) {
        render();
        message(t('Unsupported calendar. Check file size, dates and recurrence.','不支持的日历，请检查文件大小、日期和重复规则。'));
      }
    }
  }
});
function availability() {
  return {days:new FormData($('generate')).getAll('day').map(Number),start:asMinutes($('start').value),
    end:asMinutes($('end').value),rest:Number($('rest').value)};
}
function previewPlan(form) {
  const p=availability();
  const error=!p.days.length?t('Select at least one study day.','请至少选择一天。'):
    p.end<=p.start?t('End time must be later than start time.','结束时间应晚于开始时间。'):
    p.end>1380?t('Choose an end time by 23:00.','结束时间不能晚于 23:00。'):'';
  if(error) {
    $('validation').textContent=error;
    return reveal('validation');
  }
  for(const field of form.elements) field.disabled=true;
  $('validation').textContent=t('Checking deadlines and busy times…','正在核对截止日期与日程…');
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
    if(!form.isConnected) return;
    try {
      generate(s,p);
      dayOnly=false;
      render();
      reveal('preview');
    } catch {
      for(const field of form.elements) field.disabled=false;
      $('validation').textContent=t('Check your hours and try again.','请检查时间并重试。');
    }
  }));
}
document.addEventListener('submit',e=>{
  e.preventDefault();
  const form=e.target;
  const fields=new FormData(form),data=Object.fromEntries(fields);
  try {
    if(form.id==='generate') {
      return previewPlan(form);
    } else if(form.dataset.move) {
      move(s,form.dataset.move,data.day,asMinutes(data.start),Number(data.length));
      dayOnly=false;
      render();
      reveal('slot-'+form.dataset.move);
      return message(s.draft?t('Preview updated. Calendar unchanged.','预览已调整，日历未变。'):t('Session moved','学习时段已调整'));
    } else if(form.id==='question') return respond(data.input.trim());
    else if(form.id==='personal') {
      const slot=event('personal',data.title.trim(),data.day,asMinutes(data.start),Number(data.length));
      if([...s.events,...s.sessions].some(b=>overlaps(busy(b),slot))) return rejectConflict();
      s.events.push(slot);s.draft=null;s.from=data.day;s.source=s.kind='';s.personal=null;
      message(t('Personal event added','个人日程已添加'));
    }
    render();
    if(form.id==='personal') reveal('from');
  } catch { rejectConflict(); }
});
render();
