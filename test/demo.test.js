import test from 'node:test';
import assert from 'node:assert/strict';
import '../docs/academic.js';
import '../docs/school-days.js';
import '../docs/grade-lab.js';
import {create,scenarioChange,date,period,event} from '../docs/demo/scenario.js';
import {generate,accept,move,finish,issues,summary,conflicts,overlaps} from '../docs/demo/planner.js';
import {scriptedProvider,recordsProvider,officeProvider} from '../docs/demo/providers.js';
import {read,write} from '../docs/demo/files.js';
test('independent scenarios, provider consistency, record changes and reset',()=>{
  const s=create(),initial=create();
  assert.equal(s.courses.length,6);
  assert.equal(recordsProvider.read(s).grades[0].current,Math.round(period(s,0).grade));
  assert.match(scriptedProvider.answer(s,'95%').message,/Quadratics quiz/);
  const before=scriptedProvider.answer(s,'physics 95').message;
  for(let i=0;i<3;i++) scenarioChange(s);
  assert.equal(scriptedProvider.answer(s,'physics 95').message,before);
  assert.equal(s.tasks.find(a=>a.id==='past1-4').grade,94);
  assert.match(scriptedProvider.answer(s,'tomorrow').message,/Vector warm-up/);
  assert.match(scriptedProvider.answer(s,'changes').message,/Score updated/);
  assert.equal(s.tasks[0].documents[0].file,'demo/files/pendulum-lab-report.docx');
  assert.match(s.tasks[0].documents[0].html,/Sources of Error/);
  officeProvider.link(s,'lab',-1);
  assert.equal(s.tasks[0].documents.length,1);
  officeProvider.link(s,'lab',1);
  assert.equal(s.tasks[0].documents.length,2);
  assert.deepEqual(initial,create());
});
test('accepted blocks respect meetings, breaks and deadlines, with safe regeneration',()=>{
  const s=create(), deadlines=s.tasks.map(a=>a.dueAt);
  generate(s,s.prefs);
  assert.deepEqual(s.draft.unscheduled,[]);
  assert.equal(s.sessions.length,0);
  accept(s);
  assert.ok(s.sessions.length>6);
  for(const [i,e] of s.sessions.entries()){
    assert.equal(e.provider,'personal');
    assert.ok(!s.events.some(b=>overlaps(b,e)));
    assert.ok(!s.sessions.slice(i+1).some(b=>overlaps(b,e,600000)));
  }
  assert.deepEqual(s.tasks.map(a=>a.dueAt),deadlines);
  const first=s.sessions[0];
  assert.throws(()=>move(s,first.id,date(0),960,20));
  finish(s,first.id);
  for(let i=0;i<4;i++) scenarioChange(s);
  assert.ok(conflicts(s).length>0);
  generate(s,s.prefs);
  accept(s);
  assert.equal(conflicts(s).length,0);
  assert.ok(s.sessions.includes(first));
});
test('no assumed free time, half-day exceptions, all-day busy events and stale previews',()=>{
  const s=create();
  assert.throws(()=>generate(s,{...s.prefs,days:[]}));
  generate(s,{start:720,end:930,rest:5,days:[1,3]});
  assert.ok(s.draft.slots.length && s.draft.slots.every(e=>Academic.day(e.startAt)===date(3)));
  s.events.push({startAt:date(3),endAt:date(4),allDay:true});
  assert.throws(()=>accept(s));
  assert.deepEqual(s.sessions,[]);
  generate(s,s.draft.prefs);
  assert.ok(!s.draft.slots.length && s.draft.unscheduled.length);
});
test('masked iCalendar snapshots, all-day dates and unsupported input',()=>{
  const s=create();
  const rows=[{...event('personal','Private',date(0),600,60),exportId:'one'},
    {title:'Holiday',startAt:date(3),endAt:date(4),allDay:true,exportId:'two'}];
  const file=write(s,rows);
  assert.doesNotMatch(file,/Private|Holiday/);
  assert.deepEqual(read(file).map(x=>x.startAt),rows.map(x=>x.startAt));
  assert.equal(read(write(s,rows,false))[0].title,'Private');
  assert.throws(()=>read('oops'));
  assert.throws(()=>read(file.replace('SUMMARY:Busy','RRULE:FREQ=DAILY\r\nSUMMARY:Busy')));
});

test('session edits are validated and no official deadlines change',()=>{
  const s=create();
  const before=s.tasks.map(a=>a.dueAt);
  generate(s,s.prefs);
  accept(s);
  const slot=s.sessions.find(e=>e.task==='app');
  move(s,slot.id,date(3),1140,30);
  assert.equal(Academic.day(slot.startAt),date(3));
  assert.throws(()=>move(s,slot.id,date(6),1200,30));
  assert.equal(Academic.day(slot.startAt),date(3));
  assert.deepEqual(s.tasks.map(a=>a.dueAt),before);
});

test('the static calendar parser matches the pinned dependency byte for byte',async()=>{
  const {readFile}=await import('node:fs/promises');
  const asset=await readFile(new URL('../docs/demo/ical.min.js',import.meta.url));
  const installed=await readFile(new URL('../node_modules/ical.js/dist/ical.min.js',import.meta.url));
  assert.ok(asset.equals(installed),'refresh the vendored ical.js bundle when upgrading');
});

test('plan review distinguishes catch-up work, changed deadlines, collisions and rejected preferences',()=>{
  const s=create();
  generate(s,s.prefs);
  const preview=summary(s);
  assert.equal(preview.total,420);
  assert.equal(preview.left,0);
  accept(s);
  assert.equal(issues(s).size,0);
  const slot=s.sessions.find(e=>e.task==='app');
  s.tasks.find(a=>a.id==='app').dueAt=slot.endAt-60000;
  assert.equal(issues(s).get(slot),'deadline');
  assert.ok(summary(s).left>0);
  const first=s.sessions[0];
  s.events.push({...first});
  assert.equal(issues(s).get(first),'overlap');
  const accepted=s.prefs;
  generate(s,{...accepted,days:[6]});
  s.draft=null;
  assert.equal(s.prefs,accepted);
});

test('assistant routes reflect the selected date, active scores and accepted sessions',()=>{
  const s=create();
  const ask=q=>scriptedProvider.answer(s,q);
  assert.equal(ask('95%').assessment,'quiz');
  s.tasks.find(a=>a.id==='quiz').done=true;
  assert.equal(ask('95%').assessment,'force');
  assert.doesNotMatch(ask('tomorrow').message,/Quadratics/);
  generate(s,s.prefs);
  accept(s);
  const first=ask('reschedule');
  assert.equal(first.route,'session');
  assert.equal(ask('today').id,first.id);
  finish(s,first.id);
  assert.notEqual(ask('reschedule').id,first.id);
  s.today=date(2);
  assert.match(ask('tomorrow').message,/New Deal/);
  assert.equal(ask('95%').route,'grades');
  assert.equal(ask('95%').assessment,undefined);
  assert.doesNotMatch(ask('physics').message,/free-body diagram/);
});

test('recording from the Monday briefing through replanning, grades and contextual answers',()=>{
  const s=create();
  const brief=scriptedProvider.brief(s);
  assert.equal(s.today,'2026-10-05');
  assert.deepEqual(s.prefs,{start:960,end:1260,rest:10,days:[0,1,2,3,4]});
  assert.deepEqual(brief.overdue.map(a=>a.id),['lab']);
  assert.equal(brief.assessment.id,'quiz');
  assert.equal(brief.minutes,420);
  assert.equal(brief.tasks.length,8);
  assert.deepEqual(brief.commitments.map(e=>e.title),['Counselor follow-up','Soccer practice']);
  generate(s,s.prefs);
  accept(s);
  const original=structuredClone(s.sessions);
  const commitments=structuredClone(s.events);
  for(let i=0;i<5;i++) scenarioChange(s);
  assert.deepEqual(s.sessions,original);
  assert.deepEqual(s.events.slice(0,-1),commitments);
  assert.deepEqual(s.history.slice(0,4).map(h=>h.kind),['meeting','grade','posted','deadline']);
  assert.equal(s.tasks.filter(a=>a.id==='vectors').length,1);
  assert.equal(s.events.filter(e=>e.id==='meeting').length,1);
  assert.deepEqual([...issues(s)].map(([e,r])=>[e.task,r]),
    [['volunteer','overlap'],['app','deadline'],['app','deadline']]);
  const events=structuredClone(s.events);
  const official=structuredClone(s.tasks);
  generate(s,s.prefs);
  assert.deepEqual(s.sessions,original);
  assert.equal(summary(s).total,440);
  assert.equal(summary(s).left,0);
  assert.equal(summary(s).count,15);
  accept(s);
  assert.equal(issues(s).size,0);
  assert.deepEqual(s.events,events);
  assert.equal(s.sessions.find(e=>e.task==='volunteer').startAt,Date.parse('2026-10-06T17:00-04:00'));
  assert.ok(s.sessions.some(e=>e.task==='vectors'));
  assert.equal(Math.max(...s.sessions.filter(e=>e.task==='app').map(e=>e.endAt)),Date.parse('2026-10-07T18:55-04:00'));
  const physics=period(s,0);
  const projected=GradeLab.project(physics.items.map(a=>a.id==='force'?{...a,grade:95}:a),physics.weights);
  assert.deepEqual([physics.grade,projected,projected-physics.grade].map(n=>n.toFixed(2)),['82.90','85.70','2.80']);
  const answer=q=>scriptedProvider.answer(s,q);
  const changes=answer('What changed since yesterday?');
  assert.equal(changes.route,'news');
  for(const label of ['Team meeting','90 → 94','Vector warm-up','Build a route finder']) assert.ok(changes.message.includes(label));
  assert.doesNotMatch(changes.message,/overlap|conflict|accepted/i);
  assert.equal(answer('What should I work on first?').id,s.sessions[0].id);
  assert.match(answer('What is due tomorrow?').message,/Quadratics quiz.*Vector warm-up.*Prepare club/);
  assert.deepEqual(s.tasks,official);
});

test('editing a proposal validates commitments and keeps accepted and completed work until approval',()=>{
  const s=create();
  generate(s,s.prefs);
  accept(s);
  finish(s,s.sessions[0].id);
  const before=structuredClone(s.sessions);
  for(let i=0;i<4;i++) scenarioChange(s);
  generate(s,s.prefs);
  const block=s.draft.slots.find(e=>e.task==='volunteer');
  assert.throws(()=>move(s,block.id,date(0),1240,20),/conflict/);
  move(s,block.id,date(1),1025,15);
  assert.equal(summary(s).left,5);
  assert.deepEqual(s.sessions,before);
  s.draft=null;
  assert.deepEqual(s.sessions,before);
  generate(s,s.prefs);
  accept(s);
  assert.deepEqual(s.sessions[0],before[0]);
  assert.equal(s.sessions.filter(e=>e.task==='lab').length,1);
  assert.equal(summary(s).total,410);
  assert.equal(issues(s).size,0);
});
