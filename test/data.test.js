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
  assert.deepEqual(d.sync.errors, [
    {scope:'grades',reason:'requestFailed',count:1},
    {scope:'assignments',reason:'requestFailed',count:2},
  ]);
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
  assert.deepEqual(d.sync.errors,[{scope:'assignments',reason:'requestFailed',count:1}]);
  assert.equal(d.courses[0].error,'assignments');
  assert.equal(d.sync.completeness.assignments,false);
  assert.equal(d.sync.completeness.grades,true);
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

const allKnown = {grades:true, assignments:true, deadlines:true, submissions:true};

test('inaccessible historical metadata produces only a safe, scoped diagnostic', async () => {
  const summary = await buildSummary({
    ...fixture,
    section: async () => { throw Object.assign(Error('private name, ID, token'), {status:403}); },
  });
  assert.deepEqual(summary.sync, {
    complete:false, completeness:allKnown, errors:[{scope:'course', reason:'forbidden', count:1}],
  });
  assert.equal(summary.courses[1].grade,89.5);
});

test('invalid dates only affect deadline coverage and zero dates are undated', async () => {
  const summary = await buildSummary({
    ...fixture, assignments: async id => [{id:3, due:id === 1 ? '0000-00-00 00:00:00' : '2026-11-01 01:30:00'}],
  });
  assert.deepEqual(summary.sync.completeness, {...allKnown, deadlines:false});
  assert.deepEqual(summary.assignments.map(a => a.invalidDue), [false,true]);
  assert.deepEqual(summary.sync.errors,[{scope:'deadline',reason:'invalidDate',count:1}]);
});

test('conflicting totals affect only current course averages, identical totals agree', async () => {
  const grades = async section_id => [{section_id, final_grade: [
    {period_id:'final',grade:90}, {period_id:'final',grade:91}, {period_id:0,grade:71},
  ]}];
  const current = await buildSummary({...fixture, grades:() => grades(1)});
  assert.deepEqual(current.sync.completeness,{...allKnown, grades:false});
  assert.equal(current.courses[0].grade,null);
  assert.equal(current.assignments[0].gradeUnknown,false);
  const past = await buildSummary({...fixture, grades:() => grades(9)});
  assert.deepEqual(past.sync.completeness,allKnown);
  assert.equal(past.sync.errors[0].scope,'pastOverall');
  const same = await buildSummary({...fixture, grades:async () => [{section_id:1, final_grade:[
    {period_id:'final',grade:0}, {period_id:'final',grade:'0'},
  ]}]});
  assert.equal(same.sync.complete,true);
  assert.equal(same.courses[0].grade,0);
});

test('a grade service outage makes exception and grade evidence unknown', async () => {
  const summary = await buildSummary({...fixture, grades:async () => { throw {status:503}; }});
  assert.deepEqual(summary.sync.completeness,{...allKnown, grades:false});
  assert.ok(summary.assignments.every(a => a.gradeUnknown));
  assert.deepEqual(summary.sync.errors,[{scope:'grades',reason:'unavailable',count:1}]);
});

test('submission failures are aggregated without IDs, student fields, or raw errors', async () => {
  const summary = await buildSummary({
    ...fixture, me:async () => ({uid:56789, name_display:'private name'}),
    sections:async () => [{id:2345}], grades:async () => [],
    assignments:async () => [111,222,333,444].map(id => ({id,allow_dropbox:1,title:'private title'})),
    submissions:async (_,id) => {
      if (id === '444') return [];
      throw Object.assign(Error('private credentials'), {status:id === '333' ? 504 : 429});
    },
  });
  assert.deepEqual(summary.sync.completeness,{...allKnown,submissions:false});
  assert.equal(summary.sync.complete,false);
  assert.deepEqual(summary.sync.errors,[
    {scope:'submission',reason:'rateLimit',count:2}, {scope:'submission',reason:'timeout',count:1},
  ]);
  assert.deepEqual(summary.assignments.map(a => !!a.submissionCheckFailed),[true,true,true,false]);
  assert.doesNotMatch(JSON.stringify(summary.sync),/56789|2345|111|222|333|444|private/);
});

test('streaming keeps diagnostics isolated and waits for submission evidence', async () => {
  const snapshots = [];
  const source = {
    ...fixture,
    me: async () => ({uid:789}),
    grades: async () => [{section_id:1, final_grade:[{period_id:'final',grade:94}]}],
    assignments: async section => [{id:3, allow_dropbox:1, due:section === 1 ? 'invalid' : null}],
    submissions: async () => { throw Object.assign(Error('private'), {status:403}); },
  };
  const final = await buildSummary(source, {uid:'789'}, snapshot => snapshots.push(snapshot));
  assert.ok(snapshots.length >= 3);
  assert.ok(snapshots.every(s => s.partial && !s.sync.complete && !s.sync.completeness.submissions));
  assert.equal(snapshots[0].sync.completeness.assignments, false);
  assert.equal(snapshots.at(-1).sync.completeness.assignments, true);
  assert.deepEqual(snapshots.at(-1).sync.errors, [{scope:'deadline',reason:'invalidDate',count:1}]);
  assert.deepEqual(final.sync.errors, [
    {scope:'deadline',reason:'invalidDate',count:1},
    {scope:'submission',reason:'forbidden',count:2},
  ]);
  assert.equal(final.sync.completeness.grades, true);
  assert.deepEqual(final.sync, (await buildSummary(source, {uid:789})).sync);
});

test('streaming never publishes a snapshot before account identity matches', async () => {
  const snapshots = [];
  await assert.rejects(buildSummary(fixture, {uid:999}, s => snapshots.push(s)), {status:409});
  assert.deepEqual(snapshots, []);
});

test('Schoology date-only deadlines retain their day and use local end-of-day for checks',async()=>{
  const data = await buildSummary({...fixture,assignments:async id=>[
    {id:3,due:id===1?'2026-03-08':'2026-11-01'},
  ]});
  assert.equal(data.sync.complete,true);
  assert.deepEqual(data.assignments.map(a=>a.dueDay),['2026-03-08','2026-11-01']);
  assert.deepEqual(data.assignments.map(a=>new Date(a.dueAt).toISOString()),
    ['2026-03-09T03:59:59.999Z','2026-11-02T04:59:59.999Z']);
});
test('course points add up graded items, skipping excused and ungraded',async()=>{
  const d=await buildSummary({...fixture,
    sections:async()=>[{id:1,course_title:'Bio'}],
    assignments:async()=>[],
    grades:async()=>[{section_id:1,final_grade:[{period_id:'final',grade:90}],period:[{period_id:'p1',period_title:'Q1',assignment:[
      {assignment_id:3,grade:9,max_points:10},{assignment_id:4,grade:18.5,max_points:20},
      {assignment_id:5,grade:0,max_points:10,exception:1},{assignment_id:6,grade:null,max_points:10}]}]}]});
  assert.deepEqual(d.courses[0].points,{earned:27.5,possible:30});
});

// --- past gradebooks shown in a current course (schedule changes) ---
const book = (section_id, grade, ids) => ({ section_id, final_grade: [{ period_id: 'final', grade }],
  period: [{ period_id: 'p', period_title: 'Q', assignment: ids.map(assignment_id => ({ assignment_id, grade: 9, max_points: 10 })) }] });
const schedule = (grades, { current = [1], work = { 1: [3] }, name = () => 'Bio', ...rest } = {}) => buildSummary({ ...fixture,
  sections: async () => current.map(id => ({ id, course_title: name(id), section_title: String(id) })),
  section: async id => ({ course_title: name(id), section_title: String(id) }),
  assignments: async id => (work[id] || []).map(a => ({ id: a, title: 'Work ' + a })),
  grades: async () => grades, ...rest });
/** Same answer whatever order Schoology uses. */
async function bothOrders(grades, options) {
  const view = d => ({ sync: d.sync, courses: d.courses.map(c => [String(c.id), c.grade, Boolean(c.gradeUnknown), c.gradebook?.length ?? null, c.mergedFrom ?? null]).sort() });
  const a = view(await schedule(grades, options)), b = view(await schedule([...grades].reverse(), options));
  assert.deepEqual(a, b, 'does not depend on response order');
  return a;
}
const ambiguous = [{ scope: 'overall', reason: 'ambiguous', count: 1 }];

test('several past courses with the same name: shared assignments decide, not order', async () => {
  const r = await bothOrders([book(8, 70, [50]), book(9, 95, [3])]);
  assert.deepEqual(r.courses, [['1', 95, false, 1, 9], ['8', 70, false, 1, null]]);
  assert.equal(r.sync.complete, true);
});
test('several past courses that could match: grade unknown, reported, all kept', async () => {
  for (const [grades, options] of [
    [[book(8, 70, [3]), book(9, 95, [3])], {}],             // both share the work
    [[book(8, 70, [50]), book(9, 95, [60])], { work: {} }], // nothing to compare
  ]) {
    const r = await bothOrders(grades, options);
    assert.deepEqual(r.courses, [['1', null, true, null, null], ['8', 70, false, 1, null], ['9', 95, false, 1, null]]);
    assert.deepEqual(r.sync.errors, ambiguous);
    assert.equal(r.sync.completeness.grades, false, 'so the average is not shown');
  }
});
test('a past course whose work does not match is a different course', async () => {
  const r = await bothOrders([book(8, 70, [50]), book(9, 95, [60])]);
  assert.deepEqual(r.courses.map(c => c[1]), [null, 70, 95]);
  assert.equal((await bothOrders([book(9, 95, [60])])).courses[0][1], null);
  assert.equal(r.sync.complete, true, 'nothing is ambiguous');
});
test('an empty new section still recovers the only past course of that name', async () => {
  assert.deepEqual((await bothOrders([book(9, 95, [60])], { work: {} })).courses, [['1', 95, false, 1, 9]]);
});
test('one past course and two current ones: shared work picks one, otherwise unknown', async () => {
  const r = await bothOrders([book(9, 95, [3])], { current: [1, 2], work: { 1: [4], 2: [3] } });
  assert.deepEqual(r.courses, [['1', null, false, null, null], ['2', 95, false, 1, 9]]);
  const none = await bothOrders([book(9, 95, [60])], { current: [1, 2], work: {} });
  assert.deepEqual(none.courses.map(c => [c[1], c[2]]), [[null, true], [null, true], [95, false]]);
  assert.deepEqual(none.sync.errors, [{ ...ambiguous[0], count: 2 }]);
  const both = await bothOrders([book(9, 95, [3])], { current: [1, 2], work: { 1: [3], 2: [3] } });
  assert.ok(both.courses.slice(0, 2).every(c => c[1] === null && c[2]));
});
test('when the assignments could not be loaded, a name alone is not enough', async () => {
  const d = await schedule([book(9, 95, [3])], { assignments: async () => { throw { status: 503 }; } });
  assert.equal(d.courses[0].grade, null);
  assert.equal(d.courses[0].gradeUnknown, true);
});
test("a current course's own grade is never replaced or marked unknown", async () => {
  const own = { section_id: 1, final_grade: [{ period_id: 'final', grade: 88 }], period: [{ period_id: 'p', assignment: [] }] };
  const r = await bothOrders([own, book(8, 70, [3]), book(9, 95, [3])]);
  assert.deepEqual(r.courses[0].slice(0, 3), ['1', 88, false]);
  assert.equal(r.sync.complete, true);
});
