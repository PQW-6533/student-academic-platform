import test from 'node:test';
import assert from 'node:assert/strict';
import '../docs/grade-lab.js';
const {project,required}=globalThis.GradeLab;
const rows=[{category:'practice',grade:20,max:20},{category:'exams',grade:70,max:100}];
const weights=new Map([['practice',1],['exams',3]]);
test('weighted policy, raw points, empty categories, blanks and exceptions',()=>{
  assert.equal(project(rows),75);
  assert.ok(Math.abs(project(rows,weights)-77.5)<1e-10);
  assert.equal(project([{...rows[1],status:'Excused'},rows[0]],weights),100);
  assert.equal(project([{...rows[1],include:false},rows[0]]),100);
  assert.equal(project([{grade:0,max:10},{grade:null,max:100}]),0);
  assert.equal(project([{grade:12,max:0}]),null);
  assert.equal(project([],weights),null);
  assert.equal(project(rows,new Map()),null);
  assert.equal(project(rows,new Map([['practice',0],['exams',0]])),null);
});
test('inverse calculation handles active, empty and impossible categories',()=>{
  assert.equal(required([],null,'test',20,90),18);
  assert.equal(required(rows,null,'test',30,80),30);
  assert.equal(required(rows,null,'test',30,81),Infinity);
  assert.equal(required(rows,null,'test',0,90),null);
  assert.equal(required(rows,null,'test',10,30),0);
  assert.equal(required([rows[0]],weights,'exams',100,85),80);
  const score=required(rows,weights,'exams',100,85);
  assert.ok(Math.abs(project([...rows,{category:'exams',grade:score,max:100}],weights)-85)<1e-8);
  assert.equal(rows.length,2);
});
