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
  run("toggleDone('1:1');tasks.push({...tasks[1],sectionId:2}); data=shape(sample)");
  assert.equal(run("getA('1:1').done && !getA('2:1').done"),true);
  run('sample.user.uid=2;data=shape(sample)');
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
