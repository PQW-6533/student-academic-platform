import test from 'node:test';
import assert from 'node:assert/strict';
import '../docs/academic.js';
import '../docs/school-days.js';
import '../docs/grade-lab.js';
import {create,scenarioChange,date,period,event} from '../docs/demo/scenario.js';
import {generate,accept,move,finish,conflicts,overlaps} from '../docs/demo/planner.js';
import {scriptedProvider,recordsProvider,officeProvider} from '../docs/demo/providers.js';
import {read,write} from '../docs/demo/files.js';
test('independent scenarios, provider consistency, record changes and reset',()=>{
  const s=create(),initial=create();
  assert.equal(s.courses.length,6);
  assert.equal(recordsProvider.read(s).grades[0].current,Math.round(period(s,0).grade));
  assert.match(scriptedProvider.answer(s,'95%').message,/Quadratics quiz/);
  const before=scriptedProvider.answer(s,'physics 95').message;
  for(let i=0;i<3;i++) scenarioChange(s);
  assert.notEqual(scriptedProvider.answer(s,'physics 95').message,before);
  assert.match(scriptedProvider.answer(s,'tomorrow').message,/Vector warm-up/);
  assert.match(scriptedProvider.answer(s,'changes').message,/Score updated/);
  officeProvider.link(s,'lab',-1);
  assert.equal(s.tasks[0].documents.length,1);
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
  generate(s,s.prefs);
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
