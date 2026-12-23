import test from 'node:test';
import assert from 'node:assert/strict';
import '../docs/grade-lab.js';
import { buildSummary } from '../lib/summary.js';

const lab=globalThis.GradeLab;
function close(actual,expected) {
  assert.ok(Number.isFinite(actual) && Math.abs(actual-expected)<1e-9, String(actual)+' ≠ '+expected);
}
const work=[
  {id:1,title:'Check',grading_period:'q1',category_id:10,max_points:100},
  {id:2,title:'Practice',period_id:'q1',category_id:20,max_points:20},
  {id:3,title:'Check',grading_period:'q1',category_id:10,max_points:100,due:'2030-10-06 17:00:00'},
  {id:4,title:'Check',grading_period:'q2',category_id:20,max_points:80},
  {id:5,title:'Check',max_points:80}
];
function section() {
  return {section_id:9,grading_method:'weighted',
    grading_category:[{id:10,title:'Tests',weight:'70'},{id:20,title:'Practice',weight:30}],
    final_grade:[{period_id:'final',grade:'92'},
      {period_id:'q1',grade:86,grading_category:[{category_id:10,grade:'80'},{category_id:20,grade:100}]}],
    period:[{period_id:'q1',period_title:'Quarter',weight:60,assignment:[
      {assignment_id:1,grade:'80',max_points:100,category_id:10},
      {assignment_id:2,grade:20,category_id:20},
      {assignment_id:6,grade:0,exception:1,max_points:90,category_id:10},
      {assignment_id:7,grade:0,dropped:1,max_points:90,category_id:10}
    ]},{period_id:'q2',period_title:'Quarter',weight:40,assignment:[]}]};
}
async function read(gs=section(),assignments=async()=>work) {
  const summary=await buildSummary({me:async()=>({uid:1}),sections:async()=>[{id:9}],
    grades:async()=>[gs],assignments});
  return summary.courses[0].gradebook.map(p=>({...p,live:true}));
}
test('use scoped identifiers even with repeated titles, equal period names and absent grades',async()=>{
  const [p,q]=await read();
  assert.equal(p.sectionId,'9');
  assert.equal(p.weight,60);
  assert.equal(p.grade,86);
  assert.equal(p.categories[0].grade,80);
  assert.equal(p.policy,'weighted');
  assert.deepEqual(p.items.map(a=>a.id),['1','2','6','7','3']);
  assert.deepEqual(q.items.map(a=>a.id),['4']);
  assert.ok(p.issues.includes('unplaced'));
  const d=lab.prepare(p);
  assert.equal(lab.project(d.rows,d.weights),86);
  close(lab.project(d.rows),100*100/120);
  const target=d.rows.at(-1);
  // (80+90)/200 at 70% plus 20/20 at 30% = 89.5%.
  close(lab.requiredFor(d.rows,d.weights,target,89.5),90);
  target.grade=95;
  close(lab.requiredFor(d.rows,d.weights,target,89.5),90);
  assert.equal(lab.requiredFor(d.rows,d.weights,target,97),Infinity);
  assert.equal(lab.requiredFor(d.rows,d.weights,d.rows[2],90),null);
  assert.equal(lab.project(d.rows,d.weights),91.25);
  assert.equal(p.items.at(-1).grade,null);
});
test('explicit points, unknown and partial weighting, conflicts and unsupported rules',async()=>{
  const gs=section();
  delete gs.grading_method;
  assert.equal((await read(gs))[0].policy,null);
  gs.grading_method='points';
  assert.equal((await read(gs))[0].policy,'points');
  gs.grading_method='weighted';
  delete gs.grading_category[0].weight;
  assert.equal((await read(gs))[0].policy,null);
  gs.grading_category[0].drop_lowest=1;
  const [p]=await read(gs,async()=>{ throw Error('partial'); });
  assert.ok(p.issues.includes('rules') && p.issues.includes('partial'));
  const other=section(), rows=other.period[0].assignment;
  rows.push({...rows[0]});
  assert.equal((await read(other))[0].items.length,5);
  rows.push({...rows[0],grade:10});
  other.final_grade.push({period_id:'q1',grade:9});
  const [bad]=await read(other);
  assert.equal(bad.grade,null);
  assert.equal(bad.policy,null);
  assert.equal(bad.items[0].grade,null);
  assert.ok(bad.items[0].conflict);
});
test('do not turn exceptions or blank scores into zero or conflate official discrepancy with edits',async()=>{
  const gs=section();
  gs.period[0].assignment=[
    {assignment_id:1,grade:' ',max_points:10,pending:1},
    {assignment_id:2,grade:0,max_points:20,exception:3},
    {assignment_id:6,grade:null,max_points:90,exception:2},
    {assignment_id:7,grade:22,max_points:20,extra_credit:1},
  ];
  const [p]=await read(gs);
  assert.deepEqual(p.items.slice(0,3).map(i=>i.status),['Pending','Missing','Incomplete']);
  const d=lab.prepare(p);
  close(lab.project(d.rows),55);
  d.rows[1].grade=10;
  d.rows[3].grade=20;
  const result=lab.compare(p,d.baseline,d.rows,null);
  assert.equal(result.official,86);
  assert.equal(result.matches,false);
  close(result.baseline,55);
  close(result.projected,75);
  close(result.delta,20);
  assert.ok(lab.compare({grade:55.0},d.baseline,d.rows,null).matches);
  assert.equal(lab.project([{grade:1,max:0}]),null);
  assert.equal(lab.project([{grade:-1,max:1}]),null);
  close(lab.project([{grade:110,max:100}]),110);
});
test('rebase by section, period and assignment, clear affected edits and flag review',async()=>{
  const [p,q]=await read();
  const key=lab.periodKey(p);
  const d=lab.prepare(p);
  const session={drafts:new Map([[key,d]])};
  d.rows[0].changes.grade=91;
  d.rows[1].changes.grade=12;
  const changed=structuredClone(p);
  changed.items.reverse();
  changed.items.find(i=>i.id==='2').grade=18;
  changed.categories[0].weight=40;
  lab.reconcile(session,[q,changed]);
  const result=lab.prepare(changed,d);
  assert.ok(result.review);
  assert.equal(result.rows.find(i=>i.id==='1').grade,91);
  assert.equal(result.rows.find(i=>i.id==='2').grade,18);
  assert.equal(result.weights.get('category:10'),40);
  const removed={...changed,items:changed.items.filter(i=>i.id!=='1')};
  lab.reconcile(session,[removed]);
  assert.equal(lab.prepare(p,d).rows[0].grade,80);
  lab.reconcile(session,[{...p,sectionId:'other'}]);
  assert.equal(session.drafts.size,0);
  assert.ok(session.removed.has(key));
});

test('a missing period total keeps category evidence and never borrows a course total',async()=>{
  const gs=section();
  delete gs.final_grade[1].grade;
  const [p]=await read(gs);
  assert.equal(p.grade,null);
  assert.equal(p.categories[1].grade,100);
  for(const total of ['0','final']) {
    gs.period[0].period_id=total;
    gs.final_grade=[{period_id:total,grade:100}];
    const [ambiguous]=await read(gs);
    assert.equal(ambiguous.grade,null);
    assert.ok(ambiguous.issues.includes('identity'));
  }
});
test('manual category assumptions apply equally to baseline and scenario without altering source rows',()=>{
  const p={live:true,grade:86,items:[{id:'alpha',grade:80,max:100},{id:'beta',grade:20,max:20}]};
  const d=lab.prepare(p);
  d.rows[0].category='exam';
  d.rows[1].category='practice';
  d.rows[0].grade=90;
  const weights=new Map([['exam',7],['practice',3]]);
  const check=lab.compare(p,lab.modeledBaseline(d),d.rows,weights);
  close(check.baseline,86);
  close(check.projected,93);
  close(check.delta,7);
  assert.equal(d.baseline[0].category,'');
  assert.equal(p.items[0].grade,80);
});
test('baseline tolerance uses reported precision and an empty period has no comparison',()=>{
  const rows=[{grade:79.54,max:100}];
  const matches=grade=>lab.compare({grade},rows,rows,null).matches;
  assert.ok(matches(80));
  assert.ok(matches('79.5'));
  assert.ok(!matches('79.50'));
  assert.ok(!matches(''));
  assert.ok(!lab.compare({grade:0},[],[],null).matches);
});

test('closed calculator advances snapshots on every refresh and remains idempotent',async()=>{
  const [p]=await read();
  const key=lab.periodKey(p), d=lab.prepare(p);
  const session={drafts:new Map([[key,d]])};
  const changed=structuredClone(p);
  changed.categories[0].weight=40;
  lab.reconcile(session,[changed]);
  close(lab.project(d.rows,d.weights),100*62/70);
  lab.reconcile(session,[p]);
  close(lab.project(d.rows,d.weights),86);
  for(const change of [
    q=>q.policy='points',q=>q.items[0].grade=91,q=>q.items[0].categoryId='20',q=>q.grade=85
  ]) {
    const q=structuredClone(p);
    change(q);
    d.review=false;
    lab.reconcile(session,[q]);
    assert.ok(d.review);
    d.review=false;
    lab.reconcile(session,[q]);
    assert.ok(!d.review);
    lab.reconcile(session,[p]);
    assert.ok(d.review);
    assert.equal(d.official,86);
    assert.equal(d.weighted,true);
    close(lab.project(d.rows,d.weights),86);
  }
});
test('partial omissions keep drafts until a complete refresh confirms removal',async()=>{
  const [p,q]=await read();
  const key=lab.periodKey(p), d=lab.prepare(p);
  const session={drafts:new Map([[key,d]])};
  d.rows[0].changes.grade=94;
  for(const partial of [{...q,issues:['partial']},{...p,items:[],issues:['partial']},
    {temporary:true,unavailable:true,live:true}]) {
    const periods=lab.reconcile(session,[partial]);
    assert.ok(periods.some(r=>r.cached && r.id===p.id));
    assert.equal(session.drafts.get(key),d);
  }
  lab.reconcile(session,[p,q]);
  assert.equal(d.rows[0].grade,94);
  lab.reconcile(session,[q]);
  assert.ok(!session.drafts.has(key));
});
test('repeated period rows retain separate scores and conflicting catalog joins are withheld',async()=>{
  const gs=section();
  gs.period[1].assignment.push({assignment_id:1,grade:10});
  const summary=await buildSummary({me:async()=>({uid:1}),sections:async()=>[{id:9}],
    grades:async()=>[gs],assignments:async()=>work});
  assert.equal(summary.courses[0].points,null);
  const [a,b]=await read(gs);
  assert.ok(a.issues.includes('repeated') && b.issues.includes('repeated'));
  assert.equal(b.items[0].grade,10);
  assert.equal(b.items[0].max,null);
  for(const max of [100,50]) {
    const [p]=await read(section(),async()=>[...work,{...work[2],max_points:max}]);
    assert.equal(p.items.filter(i=>i.id==='3').length,max===100?1:0);
    assert.equal(p.issues.includes('conflict'),max===50);
  }
});
