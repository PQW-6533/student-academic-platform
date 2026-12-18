import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { mockCalendars } from '../examples/calendar-fixtures.js';
const A = vm.runInNewContext(readFileSync(new URL('../docs/academic.js',import.meta.url),'utf8')+';Academic');

function sample() {
  return {provider:'schoology',user:{uid:9},sync:{complete:false},courses:[{id:1,title:'Math',grade:85}],
    assignments:[{id:'q:1',sectionId:1,title:'Quiz',dueAt:100,submission:'unknown'}]};
}
test('new provider values flow through sparse overrides, original deadlines remain visible',()=>{
  const raw = sample();
  const base = A.merge(raw);
  const fields = {completed:true,dueAt:200};
  const snapshot = {items:[{id:base.assignments[0].key,kind:'assignment',fields}]};
  raw.assignments[0].title='New title';
  const model = A.merge(raw,snapshot);
  const a = model.assignments[0];
  assert.equal(a.title,'New title');
  assert.equal(a.original.dueAt,100);
  assert.equal(a.submission,'unknown');
  assert.equal(a.conflict,true);
  const events = A.calendar(model);
  assert.equal(events.length,2);
  assert.equal(events.find(e=>e.official).startAt,100);
  assert.equal(events.find(e=>!e.official).startAt,200);
  assert.ok(events.every(e=>e.endAt===null && e.assignmentKey===a.key));
  fields.dueAt=null;
  assert.equal(A.calendar(A.merge(raw,snapshot))[0].startAt,100);
  delete fields.dueAt;
  assert.equal(A.merge(raw,snapshot).assignments[0].conflict,false);
  raw.user.uid=10;
  assert.equal(A.merge(raw,snapshot).assignments[0].completed,undefined);
});
test('mock adapters coexist with deadlines, deduplicate by scoped identity and apply tombstones',async()=>{
  const changes = (await Promise.all(mockCalendars(A).map(p=>p.read()))).flat();
  const events = A.applyChanges([],changes.concat(changes));
  assert.equal(events.length,2);
  assert.equal(A.calendar(A.merge(sample()),events).length,3);
  assert.equal(events[0].startAt,Date.parse('2026-03-08T13:00Z'));
  assert.equal(events[1].exceptions.length,1);
  assert.match(events[1].recurrence,/WEEKLY/);
  assert.equal(events[1].capabilities.writeExternal,false);
  assert.equal(A.span(events[1],'Pacific/Honolulu').last,'2026-03-08');
  const more = A.applyChanges(events,[{...changes[0],account:'private'},{...changes[1],occurrence:'2026-03-22'}]);
  assert.equal(more.length,4);
  assert.equal(A.applyChanges(more,[{...changes[0],deleted:true}]).length,3);
  assert.throws(()=>A.applyChanges([],[{...changes[0],account:''}]),/identity/);
});
test('wall clock rejects gaps and repeated hours while plain dates span 23 or 25 hours',()=>{
  for (const value of ['2026-02-29T10:00','2026-03-08T02:30','2026-11-01T01:30']) {
    assert.throws(()=>A.fromWall(value),/range/);
  }
  for (const [date,hours] of [['2026-03-08',23],['2026-11-01',25]]) {
    assert.equal(A.cutoff(date)+1-A.fromWall(date+'T00:00'),hours*3600000);
    assert.equal(A.day(date,'Pacific/Auckland'),date);
  }
  const time = A.fromWall('2026-01-01T01:00','Asia/Shanghai');
  assert.equal(A.day(time,'America/Detroit'),'2025-12-31');
  assert.equal(A.span({startAt:time,endAt:A.fromWall('2026-01-01T00:00')},'America/Detroit').last,'2025-12-31');
});
test('invalid and missing dates do not turn into made-up events',()=>{
  const raw = sample();
  raw.assignments[0].dueAt=null;
  assert.equal(A.calendar(A.merge(raw)).length,0);
  const event = {provider:'personal',title:'X',id:'id',allDay:true,startAt:'2026-01-02',timezone:'UTC'};
  for (const endAt of ['2026-01-01','2026-02-30',null,42]) assert.throws(()=>A.normalize({...event,endAt}),/range/);
});

test('a course overlay on an opaque provider key propagates to dated work without altering the official grade',()=>{
  const course = A.reference('campus','a/b','course','c:7');
  const assignment = A.reference('campus','a/b','assignment','unit/1','c:7');
  const sync = {revision:'v1'};
  const rows = [
    {kind:'course',ref:course,original:{title:'Art',grade:0},sync},
    {kind:'assignment',ref:assignment,original:{courseKey:course.key,dueAt:'2026-12-01'},sync},
  ];
  const fields = {title:'Studio',color:'#ff1200',estimate:90,target:92,archived:true};
  const model = A.project(rows,{items:[{kind:'course',id:course.key,fields}]});
  assert.equal(model.courses[0].grade,0);
  assert.equal(model.courses[0].title,'Studio');
  assert.equal(model.courses[0].original.title,'Art');
  const [event] = A.calendar(model);
  assert.equal(event.title,'—');
  assert.equal(event.color,fields.color);
  assert.equal(event.allDay,true);
  assert.equal(event.startAt,'2026-12-01');
  assert.equal(event.sync.revision,'v1');
});
test('Schoology date-only deadline does not shift when viewed in another zone',()=>{
  const raw = sample();
  raw.assignments[0].dueDay='2026-03-08';
  const [event] = A.calendar(A.merge(raw));
  assert.equal(event.startAt,'2026-03-08');
  assert.equal(A.span(event,'Asia/Shanghai').last,'2026-03-08');
  assert.equal(A.cutoff(event.startAt),Date.parse('2026-03-09T03:59:59.999Z'));
});
