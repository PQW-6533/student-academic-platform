import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Execute the actual scripts, with inert DOM nodes and an in-memory origin.
function page(classic = false) {
  const root = classic ? 'classic/' : '';
  const read = f => readFileSync(new URL('../docs/' + f, import.meta.url),'utf8');
  const html = read(root + 'main.html');
  const nodes = new Map();
  const noop = () => {};
  function element(id) {
    if (!nodes.has(id)) nodes.set(id, {
      value:'', children:[], style:{setProperty:noop}, dataset:{}, classList:{add:noop, remove:noop,toggle:noop},
      querySelectorAll:()=>[], addEventListener:noop, append:noop, appendChild:noop, replaceChildren:noop,
      setAttribute:noop, remove:noop
    });
    return nodes.get(id);
  }
  function storage() {
    const items=new Map();
    return {getItem:k=>items.get(k)??null,setItem:(k,v)=>items.set(k,v),removeItem:k=>items.delete(k)};
  }
  const localStorage=storage();
  localStorage.setItem('api','https://other.invalid');
  localStorage.setItem('sap_done','["3"]');
  const calls=[];
  const context={
    document:{documentElement:element('html'),body:element('body'),getElementById:element,
      createElement:element,addEventListener:noop,querySelectorAll:()=>[]},
    localStorage,sessionStorage:storage(),navigator:{language:'en'},
    location:{hostname:'demo.invalid',search:'?api=https://other.invalid',hash:''},
    addEventListener:noop,scrollTo:noop,requestAnimationFrame:noop,setTimeout:noop,clearTimeout:noop,
    matchMedia:()=>({addEventListener:noop}),AbortSignal,
    fetch:async(url,opts)=>{calls.push([url,opts]);return Response.json({});}
  };
  context.window=context;
  vm.createContext(context);
  const run=code=>vm.runInContext(code,context);
  for (const [,src] of html.matchAll(/<script src="([^"]+)"/g)) run(read(root+src));
  return {run,element,calls,context};
}
for(const classic of [true,false]) {
  test('fixed origin, receipt guard and tab change '+classic,async()=>{
    const {run,calls,context}=page(classic);
    assert.equal(context.localStorage.getItem('api'),null);
    assert.equal(context.localStorage.getItem('sap_done'),null);
    assert.equal(calls[0][0],'/api/config');
    await assert.rejects(run("call('POST','/api/me/submit',{})"),/unconfirmed/);
    run("localStorage.setItem('token','new-account')");
    await assert.rejects(run("call('GET','/api/me/summary')"),/changed/);
    assert.equal(calls.length,2);
  });
}
function fixture() {
  const p=page();
  p.run(`const tasks=Array.from({length:155},(_,i)=>({id:i,sectionId:1,title:'Task'+i,grade:null,dueAt:null}));
    Object.assign(tasks[0],{grade:0,status:'Missing',dueAt:Date.now()-1});
    Object.assign(tasks[1],{dueAt:Date.now()+3*DAY});
    Object.assign(tasks[2],{status:'Excused'});
    Object.assign(tasks[3],{grade:0});
    Object.assign(tasks[4],{grade:1,status:'Incomplete'});
    const sample={provider:'schoology',user:{uid:1,name:'User'},sync:{complete:false},
      courses:[{id:1,title:'Art',grade:89.5,current:true}],assignments:tasks};
    data=shape(sample); renderAll();`);
  return p;
}
test('zero, exceptions, overdue, more and bilingual UI',()=>{
  const {run,element}=fixture();
  assert.equal(run('data.assignments.filter(a=>!a.done).length'),153);
  assert.equal(run('getA("1:0").missing && !getA("1:0").done'),true);
  assert.ok(!element('kpi-grid').innerHTML.includes('All caught up'));
  element('kpi-todo').onclick();
  const count=()=>element('full-assignment-list').innerHTML.match(/data-task-id=/g).length;
  assert.equal(count(),150);
  element('more-items').onclick();
  assert.equal(count(),153);
  run("lang='zh';applyLang();openAssignment('1:0')");
  assert.match(element('modal-detail-body').innerHTML,/缺交/);
  assert.ok(run('Object.keys(I18N.en).every(key=>key in I18N.zh)'));
});
test('day filter, stale search reset, per-account and per-section state',()=>{
  const {run,element}=fixture();
  run("state.search='zzz';state.day=getA('1:1').day;showTasks('day')");
  assert.equal(element('full-assignment-list').innerHTML.match(/data-task-id=/g).length,1);
  run(`const snapshot={version:1,items:[{id:getA("1:1").key,kind:'assignment',fields:{completed:true}}]};
    tasks.push({...tasks[1],sectionId:2}); data=shape(sample,snapshot)`);
  assert.equal(run("getA('1:1').done && !getA('2:1').done"),true);
  run('sample.user.uid=2;data=shape(sample,snapshot)');
  assert.equal(run("getA('1:1').done"),false);
});
test('submission check keeps a missing warning and never submits',async()=>{
  const {run,context,element}=fixture();
  context.fetch=async(url,opts)=>{
    assert.equal(opts.method,'GET');
    assert.equal(url,'/api/me/submission?sectionId=1&assignmentId=0');
    return Response.json({confirmed:true});
  };
  context.URLSearchParams=URLSearchParams;
  run("tasks[0].hasDropbox=true;data=shape(sample);openAssignment('1:0')");
  await element('check-submission').onclick();
  assert.ok(run("getA('1:0').confirmed && !getA('1:0').done"));
});
test('stale network responses rejected after account switch',async()=>{
  const {run,context}=page();
  let resolve;
  context.fetch=()=>new Promise(done=>{resolve=done;});
  const pending=run("call('GET','/api/me/summary')");
  context.localStorage.setItem('token','new-user');
  resolve(Response.json({user:{name:'Old'}}));
  await assert.rejects(pending);
});
test('partial payloads cannot establish a login or dashboard',async()=>{
  const {run}=page();
  await assert.rejects(run("call('POST','/api/login',{})"));
  await assert.rejects(run("call('GET','/api/me/summary')"));
});

for (const classic of [false, true]) {
  test('submission distinguishes a blocked write from a lost receipt, classic=' + classic, async () => {
    const {run, context} = page(classic);
    const submit = () => run("call('POST', '/api/me/submit', {})");
    context.fetch = async () => Response.json({status:'not_sent'}, {status:503});
    await assert.rejects(submit(), /Nothing was sent/);
    context.fetch = async () => Response.json({status:'unverified'}, {status:202});
    await assert.rejects(submit(), /unconfirmed/);
    context.fetch = async () => Response.json({status:'confirmed', ok:'false', revisionId:7});
    await assert.rejects(submit(), /unconfirmed/);
    context.fetch = async () => { throw new Error('network'); };
    await assert.rejects(submit(), /unconfirmed/);
  });

  test('expiry on a homework operation clears the current login, classic=' + classic, async () => {
    const {run, context} = page(classic);
    let reloads = 0;
    context.location.reload = () => reloads++;
    run("localStorage.setItem('token', tabToken='old'); localStorage.setItem('username', 'student')");
    context.fetch = async () => Response.json({code:'signed_out'}, {status:401});
    await assert.rejects(run("call('POST','/api/me/submit',{})"));
    assert.equal(context.localStorage.getItem('token'), null);
    assert.equal(context.localStorage.getItem('username'), null);
    assert.equal(reloads, 1);
  });
}

test('a late signed_out response cannot erase the replacement account', async () => {
  const {run,context} = page();
  run("localStorage.setItem('token', tabToken='old')");
  context.fetch = async () => {
    context.localStorage.setItem('token', 'new');
    return Response.json({code:'signed_out'}, {status:401});
  };
  await assert.rejects(run("call('GET','/api/me/submission')"));
  assert.equal(context.localStorage.getItem('token'), 'new');
});

test('an inaccessible historical section leaves current averages and completion visible', () => {
  const {run, element} = fixture();
  run(`sample.sync = {complete:false, completeness:{grades:true, assignments:true, deadlines:true, submissions:true},
    errors:[{scope:'course', reason:'forbidden', count:1}]};
    tasks[3].dueAt = Date.now()-1000;
    data=shape(sample); renderAll()`);
  assert.match(element('avg-badge').textContent, /89\.5%/);
  assert.match(element('kpi-grid').innerHTML, />50%<\/span>/);
  assert.match(element('partial-sync').textContent, /past course/i);
});

test('recent completion depends on the list, valid deadlines and relevant progress evidence', () => {
  const {run, element} = fixture();
  run(`tasks[3].dueAt = Date.now()-1000;
    const coverage={grades:true, assignments:true, deadlines:true, submissions:true};
    sample.sync={complete:false, completeness:coverage};
    function redraw(){ data=shape(sample); renderAll(); }`);
  function check(update, avg, pct) {
    run(update + '; redraw()');
    assert.equal(element('avg-badge').textContent.includes('89.5%'),avg,update);
    const card=element('kpi-grid').innerHTML.split('id="kpi-recent"')[1].split('id="kpi-next"')[0];
    assert.equal(/>\d+%<\/span>/.test(card),pct,update);
    assert.equal(/>\d+\/\d+</.test(card),pct,update);
  }
  check('coverage.assignments=false',true,false);
  check('coverage.assignments=true; coverage.deadlines=false',true,false);
  check('coverage.deadlines=true; coverage.grades=false',false,true);
  check('tasks[3].gradeUnknown=true',false,false);
  check('coverage.grades=true',true,false);
  check('tasks[3].gradeUnknown=false; coverage.submissions=false; tasks[1].submissionCheckFailed=true',true,true);
  check('tasks[1].dueAt=Date.now()-2000',true,false);
  check('tasks[1].dueAt=null',true,true);
});

test('unresolved dropbox checks never count as unfinished work in a percentage', () => {
  const {run,element} = fixture();
  run(`sample.sync={complete:false, completeness:{grades:true, assignments:true, deadlines:true, submissions:false}};
    Object.assign(tasks[1],{dueAt:Date.now()-1000,submissionCheckFailed:true});
    data=shape(sample); renderAll()`);
  const card = () => element('kpi-grid').innerHTML.split('id="kpi-recent"')[1].split('id="kpi-next"')[0];
  assert.doesNotMatch(card(),/>0%<|>0\/2</);
  run("getA('1:1').submission='confirmed'; setProgress(getA('1:1')); renderAll()");
  assert.match(card(),/>50%<\/span>/);
});

test('diagnostic rendering only uses known translations, even for legacy errors', () => {
  const {run,element} = fixture();
  run(`sample.sync.errors=[{scope:'private title',reason:'secret'}, {scope:'course',sectionId:12345},
    {scope:'submission',reason:'timeout',count:2,message:'private name'}];
    data=shape(sample); renderAll()`);
  const warning = () => element('partial-sync').textContent;
  assert.match(warning(),/Submission checks.*timed out.*×2/);
  assert.doesNotMatch(warning(),/private|secret|12345/);
  run("lang='zh'; applyLang()");
  assert.match(warning(),/请求超时/);
});

test('customization keeps official submission and document routing even when course and title change',()=>{
  const {run,element}=fixture();
  run(`tasks[1].canSubmit=true;
    const key=getA("1:1").key;
    data=shape(sample,{version:2,items:[
      {kind:'assignment',id:key,fields:{title:'Personal',courseKey:'local:abc',completed:true}},
      {kind:'course',id:'local:abc',fields:{title:'Robotics',color:'#112233',estimate:99}},
    ]});
    renderAll();openAssignment('1:1')`);
  assert.equal(run('getA("1:1").course.name'),'Robotics');
  assert.equal(run('getA("1:1").done'),true);
  assert.equal(run('getA("1:1").confirmed'),false);
  assert.equal(run('getA("1:1").original.title'),'Task1');
  assert.equal(run('getA("1:1").sectionId'),1);
  assert.equal(run('getA("1:1").sourceId'),1);
  assert.equal(run('currentGraded().length'),1);
  assert.match(element('modal-detail-body').innerHTML,/ti-send/);
  assert.match(element('modal-detail-body').innerHTML,/docs-box/);
});

test('a slow cross-device refresh cannot replace a newer workspace save',async()=>{
  const {run,context}=fixture();
  const sample=run('sample');
  let release;
  context.fetch=async(url,options)=>{
    if(url==='/api/me/summary?refresh=1') return new Promise(resolve=>{release=()=>resolve(Response.json(sample));});
    if(url==='/api/me/workspace' && options.method==='POST') {
      const {version,fields,id,kind}=JSON.parse(options.body);
      return Response.json({version:version+1,items:[{id,kind,fields}],changed:id});
    }
    if(url==='/api/me/workspace') return Response.json({version:0,items:[]});
    return Response.json({});
  };
  run("data=shape(sample,{version:0,items:[]})");
  const pending=run("load(true)");
  await run("toggleDone('1:1')");
  release();
  await pending;
  assert.equal(run("data.snapshot.version"),1);
  assert.equal(run("getA('1:1').done"),true);
});

test('school day labels: official dates, live changes, languages', () => {
  const { run } = page();
  const day = (date, feed) => JSON.parse(run(`JSON.stringify(SchoolDays.day(${JSON.stringify(date)}, ${JSON.stringify(feed ? [feed] : [])}))`));
  const text = (d) => d && [d.kind, d.title, d.name].join('|');
  for (const [date, want] of Object.entries({
    '2026-08-25': 'half|Half day|First day of school', '2026-09-07': 'closed|No school|Labor Day break', '2026-09-08': null,
    '2026-10-29': 'mark|End of quarter|', '2026-11-24': null, '2026-11-25': 'closed|No school|Thanksgiving break',
    '2026-12-18': null, '2026-12-21': 'closed|No school|Winter break', '2027-01-03': 'closed|No school|Winter break', '2027-01-04': null,
    '2027-01-22': 'half|Half day|Exams · End of semester 1', '2027-06-02': 'half|Half day|', '2027-06-03': 'half|Half day|Last day of school',
    '2030-06-06': 'half|Half day|Last day of school', '2030-06-07': null,
  })) assert.equal(text(day(date)), want, date);
  const rows = JSON.parse(run('JSON.stringify(SchoolDays.rows)'));
  for (const r of rows) {
    assert.ok(r.from <= r.to && (Date.parse(r.to) - Date.parse(r.from)) / 864e5 <= 15, JSON.stringify(r));
    assert.ok(![0, 6].includes(new Date(r.from).getUTCDay()), 'starts on a school day: ' + r.from);
  }
  // Only explicit notices contribute evidence.
  const event = (startAt, endAt, effect, title) => ({ startAt, endAt, allDay: true, id:title, sync:{complete:true}, effect, title, category: 'event' });
  const feed = { id:'troy-district', syncedAt:1, stale: false, range: { first: '2026-12-01', last: '2027-02-28' }, events: [
    event('2026-12-21', '2026-12-22', 'closed', 'NO SCHOOL'), event('2027-02-03', '2027-02-04', 'closed', 'NO SCHOOL - Water main'),
    event('2027-02-15', '2027-02-16', 'half', '1/2 DAY')] };
  assert.equal(text(day('2026-12-21', feed)), 'closed|No school|Winter break', 'same: the translated name');
  assert.equal(text(day('2027-02-03', feed)), 'closed|No school|NO SCHOOL - Water main', 'added later');
  assert.equal(text(day('2027-02-15', feed)), 'mark|Conflicting schedules – check with school|Mid-winter break', 'disagreement');
  assert.equal(text(day('2027-02-16', feed)), 'closed|No school|Mid-winter break', 'missing');
  assert.equal(text(day('2027-01-22', {...feed,partial:true})), 'half|Half day|Exams · End of semester 1');
  assert.equal(text(day('2026-12-26', feed)), 'closed|No school|Winter break', 'weekend inside a break');
  assert.equal(text(day('2026-11-25', feed)), 'closed|No school|Thanksgiving break', 'outside the feed');
  assert.equal(text(day('2027-02-16', { ...feed, stale: true })), 'closed|No school|Mid-winter break', 'an outdated feed does not decide');
  run("lang='zh'");
  assert.equal(text(day('2026-12-21')), 'closed|不上课|寒假');
  assert.match(day('2027-02-15', feed).title,/冲突/);
});

test('Outlook isolates pending windows, cached events and errors across connection changes', async () => {
  const {run,context}=page();
  context.URLSearchParams=URLSearchParams;
  const pending=[];
  context.fetch=()=>new Promise(resolve=>pending.push(resolve));
  const render=()=>run("OutlookCalendar.render('2027-03-13','2027-03-15')");
  const entries=()=>run("OutlookCalendar.entries().map(e=>e.title).join(',')");
  const connect=id=>run(`ms={enabled:true,calendar:true,connected:true,account:{id:'same'},connectionId:'${id}'}; renderMsCard()`);
  const reply=async (i,id,status=200)=>{
    pending[i](Response.json({connectionId:id,events:[{title:id}],code:'ms_signed_out'},{status}));
    await new Promise(setImmediate);
  };
  connect('one');
  render(); render();
  assert.equal(pending.length,1);
  run('clearMs()');
  connect('two');
  render();
  await reply(0,'one');
  assert.equal(entries(),'');
  render();
  assert.equal(pending.length,2,'old finally cannot release the new request');
  connect('three');
  render();
  await reply(2,'three');
  await reply(1,'two',409);
  assert.equal(entries(),'three');
  render();
  assert.equal(pending.length,3,'fresh window reused');
  run("ms.account={id:'different'}");
  assert.equal(entries(),'');
  render();
  run('logout()');
  await reply(3,'three');
  assert.equal(entries(),'');
});

test('late Microsoft status failure cannot disconnect a replacement',async()=>{
  const {run,context}=page();
  let rejectOld;
  context.fetch=()=>new Promise((_,reject)=>{ rejectOld=reject; });
  const old=run('ms.enabled=true; loadMs()');
  context.fetch=async()=>Response.json({connected:true,account:{id:'new'},connectionId:'new'});
  await run('resetMsAndReload()');
  rejectOld(Error('offline'));
  await old;
  assert.equal(run('ms.account.id'),'new');
});

test('grade drafts survive same-account refresh only, including after a sign-out',()=>{
  const {run}=fixture();
  run('const firstOwner=data.allCourses[0].gradeOwner');
  assert.equal(run('data=shape(sample); data.allCourses[0].gradeOwner===firstOwner'),true);
  assert.equal(run('data=shape({...sample,user:{uid:2}}); data.allCourses[0].gradeOwner===firstOwner'),false);
  assert.equal(run('data=shape(sample); data.allCourses[0].gradeOwner===firstOwner'),false);
  assert.equal(run('const nextOwner=data.allCourses[0].gradeOwner; data=null; data=shape(sample); data.allCourses[0].gradeOwner===nextOwner'),false);
  assert.equal(run("const sameUid=data.allCourses[0].gradeOwner; data=shape({...sample,provider:'other'}); data.allCourses[0].gradeOwner===sameUid"),false);
});

test('temporary section omissions preserve draft scope until a complete removal or account switch',()=>{
  const {run}=fixture();
  run('const original=data.allCourses[0].gradeOwner');
  run('data=shape({...sample,courses:[],assignments:[],partial:true})');
  assert.ok(run('data=shape(sample); data.allCourses[0].gradeOwner===original'));
  run('data=shape({...sample,courses:[],assignments:[],sync:{complete:true}})');
  assert.ok(run('data=shape(sample); data.allCourses[0].gradeOwner!==original'));
});
