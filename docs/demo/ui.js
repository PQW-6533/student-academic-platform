import {create,date,base,clock,stamp,now,text,period,notify,scenarioChange,event} from './scenario.js';
import {generate,accept,move,finish,summary,issues,conflicts,remaining,overlaps,busy} from './planner.js';
import {scriptedProvider as coach,recordsProvider,officeProvider,questions,historyLabels} from './providers.js';
import {read,write} from './files.js';

const $=id=>document.getElementById(id);
const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const t=(en,zh)=>text(s,en,zh);
let s=create(),view='home',selected=null,dayOnly=false,chat=[],tour=-1,preview=[],timer;
const days=Array.from({length:7},(_,i)=>date(i));
const labels=()=>({
  home:t('Today','今天'),work:t('Assignments','作业'),plan:t('Study planner','学习计划'),
  calendar:t('Calendar','日历'),grades:t('Grade lab','成绩模拟'),records:t('PowerSchool','PowerSchool 成绩'),
  ask:t('Ask AI','询问 AI'),news:t('Updates','通知'),task:t('Task details','任务详情')
});
const btn=(action,title,id='',style='')=>`<button type="button" data-act="${action}" data-id="${esc(id)}" class="${style}">${esc(title)}</button>`;
const link=a=>btn('task',a.title,a.id,'link');
const tag=(name,style='')=>`<span class="tag ${style}">${esc(name)}</span>`;
const panel=(title,html)=>`<section class="panel"><h2>${esc(title)}</h2>${html}</section>`;
const row=(title,sub,side='')=>`<div class="row"><div>${title}<div class="sub">${esc(sub)}</div></div>${side}</div>`;
const empty=()=>`<p class="sub">${t('Nothing here yet.','暂无内容。')}</p>`;
const course=a=>s.courses[a.course]?.name || t('Personal','个人');
const status=a=>a.done?tag(t('Done','已完成'),'ok'):a.status==='Excused'?tag(t('Excused','豁免')):
  a.dueAt<now(s)?tag(t('Overdue','已逾期'),'warn'):tag(remaining(s,a)+' min');
const taskRow=a=>row(link(a),course(a)+' · '+stamp(a.dueAt),status(a));
const tasks=items=>items.map(taskRow).join('') || empty();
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
  el.scrollIntoView({block:'start'});
}
function presenter() {
  const actions=[t('Move project deadline','项目提前截止'),t('Post homework','发布作业'),t('Update score','更新分数'),t('Add Outlook meeting','添加会议')];
  return `<div class="line"><div class="tools">${tag(t('Presenter','演示控制'))}
    <label>${t('Clock','演示时间')} <select id="today">${days.map(d=>`<option value="${d}" ${d===s.today?'selected':''}>${dayLabel(d)}</option>`).join('')}</select></label>
    <small>15:15 · Detroit · 2026</small></div>
    ${actions[s.step]?btn('change','＋ '+actions[s.step]):tag(t('All changes applied','全部变更已应用'),'ok')}</div>`;
}
function header() {
  const unread=s.history.filter(h=>h.unread).length;
  $('top').innerHTML=`<div><div class="tools"><b class="logo">AP</b><strong>Academic Platform</strong>
    ${tag(t('DEMO · Synthetic data','演示 · 虚构数据'))}</div>
    <div class="tools">${btn('tour',t('Guided tour','导览'))}${btn('language',s.zh?'English':'中文')}
    ${btn('theme',t('Light / dark','亮色 / 深色'))}${btn('reset',t('Reset demo','重置演示'))}</div></div>
    <p class="safety">${t('Synthetic data · Simulated integrations · Scripted AI. Do not enter real student information.', '虚构数据 · 模拟服务 · 脚本 AI。请勿输入真实学生信息。')}</p>
    <nav>${Object.entries(labels()).filter(([key])=>key!=='task').map(([key,title])=>
      `<button data-act="${key}" ${view===key?'aria-current="page"':''}>${title}${key==='news'?' · '+unread:''}</button>`).join('')}</nav>`;
}
function home() {
  const b=coach.brief(s), risk=s.courses[b.risk.id], next=b.next;
  return `<section class="hero">${ai(simulation())}
    <h1>${t('Good afternoon, Jordan.','下午好，Jordan。')}</h1>
    <p>${t('Troy High School · Grade 11','特洛伊高中 · 11 年级')} · ${dayLabel(s.today)}</p>
    <p>${next?esc(t('Start with ','先做 ')+next.title+' · '+remaining(s,next)+' min. '):t('You’re caught up. ','任务已完成。')}
    ${b.assessment?esc(t('Prepare for ','准备 ')+b.assessment.title+' · '+stamp(b.assessment.dueAt)):''}</p>
    <div class="tools">${btn('plan',t('Build my study plan →','制定学习计划 →'))}${route('ask')}</div></section>
    <div class="stats">${[['work',b.tasks.length,t('Open tasks','待办')],['work',b.overdue.length,t('Overdue','逾期')],['plan',b.minutes+' min',t('Work remaining','剩余工作量')]].map(([key,n,l])=>`<button data-act="${key}"><b>${n}</b>${l}</button>`).join('')}</div>
    <div class="split"><div>${panel(t('Your priorities','优先任务'),tasks(b.tasks.slice(0,5))+route('work'))}</div>
    <div>${panel(t('Briefing • watch list','简报 • 重点'),row(btn('grades',risk.name,risk.id,'link'),t('Lowest current grade. Try a what-if score.','当前最低成绩，试试模拟分数。'),tag(b.risk.grade.toFixed(1)+'%','warn'))+
      row(route('calendar'),b.conflicts.length?t('Overlapping events. Review your plan.','日程冲突，请检查计划。'):t('No overlap in known events. Verify your availability.','已知日程无冲突，请确认空闲时间。'))+
      row(route('news'),historyText(s.history[0])))}
      ${panel(t('Today’s calendar','今日日程'),agenda(s.today))}</div></div>`;
}
function work() {
  const b=coach.brief(s);
  return panel(t('Open work','待完成'),tasks(b.tasks))+
    panel(t('History & exceptions','历史和豁免'),tasks(s.tasks.filter(a=>!b.tasks.includes(a)).sort((x,y)=>y.dueAt-x.dueAt)));
}
function detail() {
  const a=task(selected), c=s.courses[a.course];
  return `<div class="split"><div>${panel(a.title,`<p>${course(a)} · ${a.type} · ${status(a)}</p>
    <p>${a.manual?t('Personal due date','个人截止'):t('Schoology deadline','Schoology 截止')} · ${stamp(a.dueAt)}</p>
    <p>${t('Priority','优先级')} ${a.priority}/3 · ${t('Difficulty','难度')} ${a.difficulty}/3 · ${a.minutes} min</p>
    <p>${a.status?esc(a.status):''} ${a.grade!=null?a.grade+' / '+a.max:''}</p>
    <div class="tools">${a.status!=='Excused' && a.grade==null?btn('done',a.done?t('Reopen personal work','重新打开'):t('Mark personally done','个人标记完成'),a.id,'primary'):''}
    ${c?route('grades',c.id):''}${route('plan')}</div>
    <p class="sub">${t('Personal progress never submits schoolwork.','个人进度不会提交作业。')}</p>`)}
    ${c?panel(t('Teacher materials','教师资料'),`<p>${c.teacher} · ${c.unit}</p><details><summary>📎 ${c.unit}.txt</summary><p>${esc(c.guide)}</p>${btn('download',t('Download sample','下载示例'),c.id)}</details>`):''}</div>
    ${panel(t('Microsoft 365 · simulation','Microsoft 365 · 模拟'),`<div class="tools">${btn('word',t('Create Word document','创建 Word 文档'))}
    <select id="drive" aria-label="OneDrive">${officeProvider.files.map((f,i)=>`<option value="${i}">${esc(f)}</option>`).join('')}</select>
    ${btn('link',t('Link from OneDrive','关联 OneDrive 文件'))}</div>
    ${a.documents.map((d,i)=>`<h3>${esc(d.title)}</h3><textarea aria-label="${esc(d.title)}" maxlength="4000" data-doc="${i}">${esc(d.body)}</textarea>`).join('')}
    <small>${t('Mock drafts stay in this tab until reset or reload.','模拟草稿仅保留到重置或刷新。')}</small>`)}</div>`;
}
function grades() {
  const c=s.courses[+selected] || s.courses[0];
  const p=period(s,c.id);
  return `<div class="split"><div>${panel(t('Schoology • Q1','Schoology • 第一季度'),s.courses.map(x=>row(btn('grades',x.name,x.id,'link'),x.teacher,tag(period(s,x.id).grade.toFixed(1)+'%'))).join(''))}
    ${panel(c.name,`<p>${t('Assessment weight 70% · Coursework 30%','考试占 70% · 作业占 30%')}</p>`+p.items.map(a=>row(link(a),a.category,a.grade==null?status(a):tag(a.grade+'/'+a.max))).join(''))}</div>
    ${panel(t('What if?','成绩模拟')+' · '+c.name,'<div id="lab"></div>')}</div>`;
}
function records() {
  const data=recordsProvider.read(s);
  const names={late:t('Tardy','迟到'),absent:t('Absent','缺席'),present:t('Present','出勤')};
  return `<p>${t('Simulated official records • Q1, 2026. Whole-number grades from the same course data.','模拟官方记录 • 2026 年第一季度。课程成绩四舍五入。')}</p>
    <div class="split">${panel(t('Last Monday → current grade','上周一 → 当前成绩'),data.grades.map(g=>row(btn('grades',s.courses[g.id].name,g.id,'link'),g.period,tag(g.progress.toFixed(1)+'% → '+g.current+'%'))).join(''))}
    ${panel(t('Attendance • last 15 school days','出勤 • 过去 15 个上课日'),data.attendance.reverse().map(a=>row(a.day,'',tag(names[a.status],a.status==='present'?'ok':'warn'))).join(''))}</div>`;
}
function session(e,editable,problem) {
  const start=stamp(e.startAt), length=(e.endAt-e.startAt)/60000;
  return `<div class="block" id="slot-${esc(e.id)}" tabindex="-1">${problem?tag(({deadline:t('After deadline','超过截止时间'),overlap:t('Overlap','冲突'),past:t('Missed block','错过的时段')})[problem],'warn'):''}${link(task(e.task))}<p>${range(e)} · ${length} min</p>
    ${e.completed?tag(t('Completed','已完成'),'ok'):editable?`<div class="tools">${btn('finish',t('Complete block','完成时段'),e.id)}
      <details><summary>${t('Edit time','调整时间')}</summary>
        <form data-move="${esc(e.id)}"><label>${t('Date','日期')}<input name="day" type="date" value="${start.slice(0,10)}" min="${base}" max="${date(6)}" required></label>
        <label>${t('Start','开始')}<input type="time" name="start" value="${start.slice(11)}" required></label>
        <label>min<input type="number" name="length" min="1" max="180" value="${length}" required></label>
        <button>${t('Save time','保存时间')}</button></form></details></div>`:''}</div>`;
}
function plan() {
  const p=s.availability || s.draft?.prefs || s.prefs;
  const report=summary(s);
  const slots=s.draft?.slots ?? s.sessions;
  const visible=slots.filter(e=>!dayOnly || Academic.day(e.startAt)===s.today);
  return `${ai(simulation())}<div class="split"><div>${panel(t('When can you study?','何时学习？'),`<form id="generate"><p id="validation" role="alert" tabindex="-1"></p>
    <div class="tools">${days.map((d,i)=>`<label><input type="checkbox" name="day" value="${i}" ${p.days.includes(i)?'checked':''}>${dayLabel(d)}</label>`).join('')}</div>
    <div class="line"><label>${t('From','从')}${clockField('start',p.start)}</label><label>${t('Until','到')}${clockField('end',p.end)}</label>
    <label>${t('Break (min)','休息（分钟）')}<input type="number" id="rest" min="0" max="60" required value="${p.rest}"></label></div>
    <p class="sub">${t('Confirm these Detroit hours yourself. District coverage is incomplete. Weekdays start after 16:00, half days after 13:00. Busy events are blocked. Late work is catch-up only.','请确认底特律可用时间。学区信息不完整。平日16点后，半天课13点后；避开已有日程，逾期仅作补做。')}</p>
    <button class="primary">${t('Confirm availability & generate','确认时间并生成计划')}</button></form>`)}
    <details><summary>${t("Busy times","占用时间")}</summary>${panel(t('Constraints','时间限制'),`<p>${t('Hard tasks use 35-minute blocks. Other blocks last up to 45 minutes.','高难度任务每次35分钟，其他最多45分钟。')}</p>`+
      s.events.filter(e=>days.includes(Academic.day(e.startAt))).map(e=>row(esc(e.title),range(e))).join('')+route('calendar'))}</details></div>
    <section class="panel" id="preview" tabindex="-1">
      <h2>${s.draft?t('Week preview ready','本周预览已生成'):t('Accepted sessions','已接受的时段')}</h2>
      <div class="metrics" role="status">
        <span>${t('Scheduled','已安排')}<b>${report.total} min</b></span>
        <span>${t('Unscheduled','未安排')}<b>${report.left} min</b></span>
        <span>${t('Sessions','时段')}<b>${report.count}</b></span>
      </div>
      ${report.invalid.size?tag(t('Conflict detected • edit or regenerate','检测到冲突，请调整或重新生成'),'warn'):''}
      ${s.draft?`<p class="sub">${report.count?t('Accepting replaces unfinished sessions for the entire week.','接受将替换整周未完成的学习时段。'):report.left?t('No time fits. Select more days or extend your hours before the deadlines.','没有合适时间。请增加天数或延长截止前的可用时间。'):t('All work is complete.','任务已完成。')}</p>
        <div class="tools"><button class="primary" data-act="accept" ${report.count?'':'disabled'}>${t('Accept week','接受整周计划')}</button>
        ${btn('reject',t('Reject','拒绝'))}</div>`:''}
      ${slots.length?`<div class="line">${btn('toggle',dayOnly?t('Show week','查看整周'):t('Today only','仅今天'))}${route('calendar')}</div>`:''}
      ${report.left && slots.length?`<details><summary>${t('Work without a slot','未安排的任务')} (${report.missing.length})</summary>${report.missing.map(u=>row(link(task(u.id)),'',tag(u.minutes+' min','warn'))).join('')}</details>`:''}
      ${visible.map(e=>session(e,!s.draft,report.invalid.get(e))).join('') ||
        (dayOnly?t('No sessions today. Show the week for other days.','今天没有时段，请查看整周。'):s.draft?'':t('Confirm when you can study to preview a plan.','确认可用时间后预览计划。'))}
    </section></div>`;
}
function calendarItems() {
  const deadlines=Academic.calendar({assignments:s.tasks.filter(a=>a.status!=='Excused'),events:[],courses:[]});
  return [...deadlines,...s.events,...s.sessions];
}
function agenda(day) {
  const school=SchoolDays.resolve(day), conflict=conflicts(s);
  const items=calendarItems().filter(e=>{
    const span=Academic.span(e,Academic.schoolZone);
    return span.first<=day && span.last>=day;
  }).sort((a,b)=>Number(b.allDay)-Number(a.allDay)||a.startAt-b.startAt);
  const schedule=school.status==='half'?tag(t('Half day · TSD','半天课 · 学区')):school.status==='closed'?tag(t('No school · TSD','不上课 · 学区')):'';
  return schedule+(items.map(e=>{
    const deadline=e.kind==='deadline';
    const when=e.allDay?t('All day','全天'):deadline || e.point?stamp(e.startAt).slice(11):range(e);
    return `<div class="block ${e.provider}"><small>${esc(when)} · ${esc(e.provider)}</small><br>
      ${deadline?link(task(e.assignmentKey)):e.task?btn('plan',e.title,'','link'):esc(e.title)}
      ${e.completed?' ✓':''} ${conflict.includes(e)?tag(t('Overlap','冲突'),'warn'):''}</div>`;
  }).join('') || empty());
}
function calendar() {
  const from=s.from || base;
  return `<div class="line">${btn('prev','← '+t('Week','上周'))}${btn('current',t('This week','本周'))}${btn('next',t('Week','下周')+' →')}
    <label>${t('Start date','起始日期')}<input id="from" type="date" min="2026-01-01" max="2030-12-24" value="${from}"></label></div>
    <p class="sub">${t('Detroit time • District print revision 2026-06-29. No live updates. Unmarked dates are unverified.','底特律时间 • 学区印刷版 2026-06-29。无实时更新，未标记日期未核实。')}</p>
    <div class="grid">${Array.from({length:7},(_,i)=>Academic.advance(from,i)).map(d=>panel(dayLabel(d),agenda(d))).join('')}</div>
    ${panel(t('Personal event','个人日程'),`<form class="tools" id="personal">
      <input type="text" name="title" maxlength="100" required placeholder="${t('Event name','名称')}" aria-label="${t('Event name','名称')}">
      <label>${t('Date','日期')}<input name="day" type="date" value="${s.today}" min="2026-01-01" max="2030-12-24" required></label>
      <label>${t('Start','开始')}<input type="time" name="start" value="19:00" required></label>
      <label>min<input name="length" type="number" min="1" max="480" value="30" required></label>
      <button>${t('Add event','添加')}</button></form>`)}
    ${panel(t('Calendar files · local only','日历文件 · 仅本地'),`<p>${t('Use synthetic .ics samples only. Single events with explicit dates, up to 128 KB. Imported titles and times stay in memory.','请仅用虚构 .ics 文件。限有明确日期的非重复事件，最大128 KB。仅在内存保存标题和时间。')}</p>
      <div class="tools"><input id="file" type="file" accept=".ics" aria-label="iCalendar">
      <label><input id="mask" type="checkbox" checked>${t('Hide titles','隐藏标题')}</label>
      ${btn('export',t('Export displayed week (.ics)','导出本周 (.ics)'))}</div>
      ${preview.length?preview.map((e,i)=>`<div><label><input type="checkbox" checked data-import="${i}">${esc(e.title)} · ${range(e)}</label></div>`).join('')+btn('import',t('Import selected','导入选中项')):''}`)}`;
}
function historyText(h) {
  return [t(...historyLabels[h.kind]),task(h.id)?.title,h.detail].filter(Boolean).join(' · ');
}
function news() {
  return panel(t('Activity history','活动记录'),btn('read',t('Mark all read','全部已读'))+
    s.history.map((h,i)=>row(btn('notice',historyText(h),i,'link'),stamp(h.at),h.unread?tag(t('New','新')):'')).join(''));
}
function ask() {
  return panel(simulation(),`<div class="tools">${questions.map((q,i)=>btn('question',t(...q),i)).join('')}</div>
    <div aria-live="polite">${chat.map(({input,response})=>`<div class="block"><b>${esc(input)}</b><p>${esc(response.message)}</p>
    ${response.route?route(response.route,response.id):''}</div>`).join('')}</div>
    <form id="question" class="line"><input type="text" aria-label="${t('Question','问题')}" name="input" placeholder="${t('Try a suggested question…','试试建议问题…')}" maxlength="250" required>
    <button class="primary">${t('Ask','提问')}</button></form>`);
}
const screens={home,work,task:detail,grades,plan,calendar,ask,records,news};
const stops=['home','work','grades','records','plan','calendar','ask','news'];
function render(navigate=false) {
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
  if(view==='grades') GradeLab.mount($('lab'),[period(s,+selected||0)],s.zh?'zh':'en');
  if(navigate) { $('content').focus(); window.scrollTo(0,0); }
  else if(focused?.dataset.act) {
    const match=[...document.querySelectorAll('[data-act]')].find(b=>
      b.dataset.act===focused.dataset.act && b.dataset.id===focused.dataset.id);
    (match || $('content')).focus({preventScroll:true});
  }
}
function go(key,id='') {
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
  chat.unshift({input,response:coach.answer(s,input)});
  chat=chat.slice(0,12);
}
function rejectConflict() {
  message(t('Check availability, busy times, breaks and deadlines.','请核对空闲时间、日程冲突、休息和截止时间。'));
}
function act(key,id) {
  if(Object.hasOwn(screens,key)) return go(key,id);
  switch(key) {
    case 'reset':
      if(!confirm(t('Restore the original demo and discard local changes?','恢复初始演示并放弃本地变更？'))) return;
      s=create();chat=[];preview=[];tour=-1;dayOnly=false;
      message('');
      document.documentElement.dataset.theme='light';
      return go('home');
    case 'theme': {
      const root=document.documentElement;
      root.dataset.theme=root.dataset.theme==='dark'?'light':'dark';
      return;
    }
    case 'language':s.zh=!s.zh;break;
    case 'tour':tour=0;return go('home');
    case 'step':
      if(++tour<stops.length) return go(stops[tour]);
      tour=-1;break;
    case 'exit':tour=-1;break;
    case 'change':
      scenarioChange(s);
      if(s.step===4 && conflicts(s).length) notify(s,'conflict',null,conflicts(s).map(e=>e.title).join(' / '));
      message(historyText(s.history[0]));
      break;
    case 'done': {
      const a=task(id);
      if(!a || a.status==='Excused' || a.grade!=null) return;
      a.done=!a.done;
      if(a.done) s.sessions=s.sessions.filter(e=>e.task!==id || e.completed);
      s.draft=null;notify(s,'personal',id);break;
    }
    case 'word':case 'link':officeProvider.link(s,selected,key==='word'?-1:+$('drive').value);break;
    case 'download':return save('study-guide.txt',s.courses[id].guide,'text/plain');
    case 'read':s.history.forEach(h=>h.unread=false);break;
    case 'notice': {
      const h=s.history[id];h.unread=false;
      return h.id?go('task',h.id):go(h.kind==='accepted'?'plan':'calendar');
    }
    case 'question':respond(t(...questions[id]));break;
    case 'toggle':dayOnly=!dayOnly;break;
    case 'reject':s.draft=null;break;
    case 'accept':accept(s);s.from=base;message(t('Study blocks added to your calendar','已添加学习时段'));break;
    case 'finish':finish(s,id);break;
    case 'next':case 'prev': {
      const d=Academic.advance(s.from || base,key==='next'?7:-7);
      if(d>='2026-01-01' && d<='2030-12-24') s.from=d;
      break;
    }
    case 'current':s.from=base;break;
    case 'export': {
      const from=s.from || base,to=Academic.advance(from,7);
      const rows=calendarItems().filter(e=>{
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
}
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-act]');
  if(!b) return;
  try { act(b.dataset.act,b.dataset.id || ''); }
  catch { message(t('Action unavailable. Check your selection.','操作失败，请检查选择。')); }
});
document.addEventListener('input',({target:x})=>{
  if(x.form?.id==='generate') {
    s.availability=availability();
    if(s.draft) {
      $('preview').querySelector('[data-act=accept]').disabled=true;
      $('preview').querySelector('h2').textContent=t('Hours changed • generate again','时间已更改，请重新生成');
      s.draft=null;
    }
  }
  if(x.dataset.doc!=null) task(selected).documents[x.dataset.doc].body=x.value;
});
document.addEventListener('change',async({target:x})=>{
  if(x.id==='today' && days.includes(x.value)) {
    const last=now(s);
    s.today=x.value;s.draft=null;
    for(const a of coach.brief(s).tasks) {
      if(last<=a.dueAt && a.dueAt<now(s)) notify(s,'overdue',a.id);
      else if(last+86400000<a.dueAt && a.dueAt<=now(s)+86400000) notify(s,'soon',a.id);
    }
    render();
  }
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
  form.querySelector('button').disabled=true;
  $('validation').textContent=t('Checking deadlines and busy times…','正在核对截止日期与日程…');
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
    if(!form.isConnected) return;
    try {
      generate(s,p);
      dayOnly=false;
      render();
      reveal('preview');
    } catch {
      form.querySelector('button').disabled=false;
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
    } else if(form.id==='question') respond(data.input.trim());
    else if(form.id==='personal') {
      const slot=event('personal',data.title.trim(),data.day,asMinutes(data.start),Number(data.length));
      if([...s.events,...s.sessions].some(b=>overlaps(busy(b),slot))) return rejectConflict();
      s.events.push(slot);s.draft=null;s.from=data.day;
    }
    render();
  } catch { rejectConflict(); }
});
render();
