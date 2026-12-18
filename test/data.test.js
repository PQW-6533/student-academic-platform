import test from 'node:test';
import assert from 'node:assert/strict';
import {Schoology} from '../lib/schoology.js';
import {buildSummary} from '../lib/summary.js';
import {dueInstant} from '../lib/time.js';

const fixture = {
  me: async () => ({uid:1}),
  sections: async () => [1,2].map(id=>({id,course_title:'Art'})),
  section: async () => ({course_title:'Art'}),
  assignments: async id => [{id:3,title:'Work '+id}],
  grades: async () => [{section_id:9,final_grade:[{grade:72,period_id:0}]},
    {section_id:2,final_grade:[{period_id:0,grade:89.5},{period_id:2,grade:66}],
      period:[{period_id:2,assignment:[{assignment_id:3,exception:3,grade:0}]}]}]
};
test('same title and assignment IDs remain distinct',async()=>{
  const d=await buildSummary(fixture);
  assert.deepEqual(d.courses.map(c=>c.grade),[null,89.5,72]);
  assert.equal(d.courses[1].gradebook[0].items[0].title,'Work 2');
  assert.deepEqual(d.assignments.map(a=>a.grade),[null,0]);
  assert.equal(d.assignments[1].status,'Missing');
  assert.equal(d.sync.complete,true);
});
test('partial data contains no upstream error details',async()=>{
  const fail=async()=>{throw Error('synthetic-secret');};
  const d=await buildSummary({...fixture,grades:fail,assignments:fail});
  assert.equal(d.sync.complete,false);
  assert.equal(d.sync.errors.length,3);
  assert.ok(!JSON.stringify(d).includes('synthetic-secret'));
});
for (const [raw,iso] of [
  ['2026-12-18 23:59:00','2026-12-19T04:59:00Z'],
  ['2026-07-01 10:00:00','2026-07-01T14:00:00Z'],
  ['2026-11-01T01:30:00-04:00','2026-11-01T05:30:00Z'],
  ['2026-11-01 01:30:00',null],['2026-03-08 02:30:00',null],
  ['2026-02-30 12:00:00',null],[null,null]
]) test('Detroit wall time '+raw,()=>assert.equal(dueInstant(raw),iso ? Date.parse(iso) : null));
for(const n of [0,150,151,200,201,401]) test('pagination '+n,async()=>{
  const client=new Schoology('demo','demo');
  const rows=Array.from({length:n},(_,id)=>({id}));
  client.get=async path=>{
    const offset=Number(new URL(path,'https://test.invalid').searchParams.get('start'));
    return {assignment:rows.slice(offset,offset+200),total:n};
  };
  assert.deepEqual(await client.assignments(1),rows);
});
test('short pages, duplicates and links never switch destination',async()=>{
  const client=new Schoology('demo','demo');
  let page=0;
  client.get=async path=>{
    assert.ok(path.startsWith('/sections/1/'));
    return page++ ? {assignment:[{id:2},{id:3}]} :
      {assignment:[{id:1},{id:2}],links:{next:'https://other.invalid'}};
  };
  assert.equal((await client.assignments(1)).length,3);
  client.get=async()=>({assignment:[{id:1}],total:2});
  await assert.rejects(client.assignments(1),/Repeated/);
});
test('malformed collections never represent an empty course',async t=>{
  t.mock.method(global,'fetch',async()=>new Response('<html>Unavailable</html>'));
  await assert.rejects(new Schoology('demo','demo').assignments(5));
});
test('mixed final and non-final pages advance by group width',async()=>{
  const c=new Schoology('demo','demo');
  c.get=async path=>{
    if(path.includes('start=0'))return {assignment:Array.from({length:210},(_,id)=>({id,is_final:id>=200?1:0}))};
    assert.match(path,/start=200&/);
    return {assignment:[{id:210}]};
  };
  assert.equal((await c.assignments(1)).length,211);
});
test('page two failure marks only the affected section partial',async()=>{
  const c=new Schoology('demo','demo');
  c.get=async path=>{
    if (path.includes('start=0'))return {assignment:[{id:1}],total:2};
    throw Error('failed');
  };
  const d=await buildSummary({...fixture,assignments:id=>id===1?c.assignments(id):fixture.assignments(id)});
  assert.deepEqual(d.sync.errors,[{scope:'assignments',sectionId:1}]);
  assert.equal(d.assignments[0].sectionId,2);
});
test('period array order never picks a grade, ambiguous deadlines flagged',async()=>{
  const d=await buildSummary({...fixture,
    grades:async()=>[{section_id:1,final_grade:[{grade:95,period_id:10},{grade:72,period_id:11}]}],
    assignments:async()=>[{id:2,due:'2026-11-01 01:30:00'}]});
  assert.equal(d.courses[0].grade,null);
  assert.equal(d.assignments[0].invalidDue,true);
  assert.equal(d.sync.complete,false);
});
test('assignment fan-out never exceeds four workers',async()=>{
  let active=0, high=0;
  const d=await buildSummary({...fixture,
    sections:async()=>Array.from({length:16},(_,id)=>({id})),
    assignments:async()=>{
      high=Math.max(high,++active);
      await new Promise(resolve=>setImmediate(resolve));
      active--;
      return [];
    }});
  assert.equal(d.courses.length,16);
  assert.equal(high,4);
});
test('conflicting period grades never pick a winner by order',async()=>{
  const periods=[0,94].map(grade=>({assignment:[{assignment_id:3,grade}]}));
  const d=await buildSummary({...fixture,grades:async()=>[{section_id:1,period:periods}]});
  assert.equal(d.assignments[0].grade,null);
  assert.equal(d.sync.errors[0].scope,'gradeConflict');
});

test('a later page without a total cannot hide a truncated collection', async () => {
  const client = new Schoology('demo', 'demo');
  const pages = [{ total: '3', assignment: [{ id: 1 }] }, { assignment: [{ id: 2 }] }, { assignment: [] }];
  client.get = async () => pages.shift();
  await assert.rejects(client.assignments(1), /Incomplete page/);
});
test('overall grade uses Schoology period_id "final"',async()=>{
  const d=await buildSummary({...fixture,grades:async()=>[{section_id:1,final_grade:[{period_id:'p1',grade:80},{period_id:'final',grade:85}]}]});
  assert.equal(d.courses.find(c=>String(c.id)==='1').grade,85);
  assert.equal(d.sync.complete,true);
});
test('schedule change: old section grades show in the current course',async()=>{
  const d=await buildSummary({...fixture,
    sections:async()=>[{id:1,course_title:'Bio',section_title:'5'}],
    section:async()=>({course_title:'Bio',section_title:'4'}),
    assignments:async()=>[{id:3,title:'Lab'}],
    grades:async()=>[{section_id:9,final_grade:[{period_id:'final',grade:90}],
      period:[{period_id:'p1',period_title:'Q1',assignment:[{assignment_id:3,grade:9,max_points:10}]}]}]});
  assert.equal(d.courses.length,1);
  assert.equal(d.courses[0].grade,90);
  assert.equal(d.courses[0].gradebook[0].items[0].title,'Lab');
  assert.equal(d.assignments[0].grade,9);
});
test('turned-in ungraded work is marked confirmed',async()=>{
  const d=await buildSummary({...fixture,
    sections:async()=>[{id:1,course_title:'Bio'}],
    assignments:async()=>[{id:3,title:'Sent',allow_dropbox:'1'},{id:4,title:'Not sent',allow_dropbox:'1'},{id:5,title:'Draft',allow_dropbox:'1'}],
    grades:async()=>[],
    submissions:async(sec,id)=>({'3':[{revision_id:1,draft:0}],'4':[],'5':[{revision_id:1,draft:1}]})[id]});
  assert.deepEqual(d.assignments.map(a=>a.submission),['confirmed','unknown','unknown']);
});
