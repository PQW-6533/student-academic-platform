import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openWorkspace, ownerKey } from '../lib/workspace.js';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'academic-'));
  const file = join(dir, 'workspace.sqlite');
  let store = openWorkspace(file);
  t.after(() => { store.close(); rmSync(dir,{recursive:true,force:true}); });
  return { store, file, restart() { store.close(); return store = openWorkspace(file); } };
}
const a = ownerKey('alice',9), b = ownerKey('bob',9);
const course = { op:'create', kind:'course', version:0, fields:{title:'Biology',estimate:81,target:90} };

test('workspace survives restart, rejects lost updates and isolates account and provider identity', t => {
  const f = fixture(t);
  assert.equal(statSync(f.file).mode & 0o077, 0);
  const {changed:id} = f.store.write(a,course);
  const db = f.restart();
  assert.equal(db.read(a).items[0].fields.target,90);
  for (const owner of [b,ownerKey('alice',10)]) {
    assert.deepEqual(db.read(owner),{version:0,items:[]});
    assert.throws(()=>db.write(owner,{...course,op:'save',id}),/missing/);
    assert.throws(()=>db.write(owner,{...course,kind:'assignment',fields:{title:'Test',courseKey:id}}),/reference/);
    assert.equal(db.read(owner).version,0);
  }
  assert.throws(()=>db.write(a,course),/stale/);
  db.write(a,{...course,op:'save',id,version:1,fields:{title:'Science',archived:true}});
  assert.equal(db.read(a).items[0].fields.title,'Science');
  assert.equal(db.write(a,{op:'delete',kind:'course',id,version:2}).items.length,0);
});

test('linked work prevents deletion until reassigned, account removal erases only its own graph', t => {
  const {store} = fixture(t);
  const key = store.write(a,course).changed;
  const fields = {title:'Project',courseKey:key,subtasks:[{title:'Read',done:false}]};
  const id = store.write(a,{version:1,op:'create',kind:'assignment',fields}).changed;
  assert.throws(()=>store.write(a,{version:2,op:'delete',kind:'course',id:key}),/linked/);
  store.write(a,{version:2,op:'save',kind:'assignment',id,fields:{...fields,completed:true,courseKey:null}});
  store.write(a,{version:3,op:'delete',kind:'course',id:key});
  store.write(a,{version:4,op:'delete',kind:'assignment',id});
  assert.equal(store.read(a).items.length,0);
  store.write(b,course);
  store.write(a,{...course,version:5});
  store.erase(a);
  assert.equal(store.read(a).items.length,0);
  assert.equal(store.read(b).items.length,1);
});

test('sparse override supports explicit null, reset and no official status writes',t=>{
  const {store} = fixture(t);
  const change = {op:'save',version:0,kind:'assignment',id:'ext:["schoology","acct","assignment","math","hw:abc"]'};
  for(const fields of [{submission:'confirmed'},{grade:100},{subtasks:[{title:'',done:false}]},{dueAt:'2025-02-29'},{startAt:100,dueAt:1}]) {
    assert.throws(()=>store.write(a,{...change,fields}),/invalid|range/);
  }
  const fields = {dueAt:null,completed:true};
  assert.deepEqual(store.write(a,{...change,fields}).items[0].fields,fields);
  assert.throws(()=>store.write(a,{...change,version:1,op:'delete'}),/invalid/);
  assert.deepEqual(store.write(a,{...change,version:1,op:'reset'}).items,[]);
});

test('events validate exclusive ranges, zones, associations and preferences',t=>{
  const {store} = fixture(t);
  const assignmentKey = store.write(a,{version:0,op:'create',kind:'assignment',fields:{title:'Paper'}}).changed;
  const fields = {title:'Write',assignmentKey,type:'study',timezone:'America/Detroit',allDay:true,startAt:'2026-03-08',endAt:'2026-03-09'};
  const create = {version:1,op:'create',kind:'event',fields};
  for (const bad of [{endAt:fields.startAt},{endAt:100},{timezone:'Invalid'},{color:'red'},{allDay:false}]) {
    assert.throws(()=>store.write(a,{...create,fields:{...fields,...bad}}),/invalid|range/);
  }
  store.write(a,create);
  assert.throws(()=>store.write(a,{op:'delete',id:assignmentKey,kind:'assignment',version:2}),/linked/);
  store.write(a,{op:'save',id:'preferences',kind:'preferences',version:2,fields:{view:'week',weekStart:1}});
  store.erase(a);
  assert.equal(store.read(a).items.length,0);
});

test('unknown database schema is left intact',t=>{
  const {file} = fixture(t);
  const db = new DatabaseSync(file);
  db.exec('PRAGMA user_version=99');
  assert.throws(()=>openWorkspace(file),/Unknown/);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version,99);
  db.close();
});

test('bulk actions are atomic, revision checked, scoped and restricted to personal fields',t=>{
  const {store}=fixture(t);
  const id=store.write(a,{version:0,op:'create',kind:'assignment',fields:{title:'Essay',notes:'Keep'}}).changed;
  const other=store.write(b,{version:0,op:'create',kind:'assignment',fields:{title:'Other'}}).changed;
  const ext='ext:["schoology","9","assignment","11","1"]';
  const subject={provider:'schoology',uid:'9'};
  const bulk={version:1,op:'bulk',ids:[id,ext],fields:{priority:'high',pinned:true,completed:true}};
  assert.throws(()=>store.write(a,{...bulk,ids:[id,other]},subject),/missing/);
  assert.throws(()=>store.write(a,{...bulk,fields:{submission:'confirmed'}},subject),/invalid/);
  assert.throws(()=>store.write(a,{...bulk,ids:[id,ext.replace('"9"','"8"')]},subject),/reference/);
  assert.equal(store.read(a).items[0].fields.pinned,undefined);
  const r=store.write(a,bulk,subject);
  assert.equal(r.version,2);
  assert.equal(r.items.find(i=>i.id===id).fields.notes,'Keep');
  assert.ok(r.items.every(i=>i.fields.pinned && i.fields.priority==='high'));
  assert.equal(store.read(b).items[0].fields.pinned,undefined);
  assert.throws(()=>store.write(a,bulk),/stale/);
});

test('named filters survive restart and calendar settings stay separate across accounts',t=>{
  const f=fixture(t);
  const filter={name:'Study',query:'lab',course:'all',status:'todo',day:null,pinned:false,
    priority:'high',difficulty:'',sort:'deadline',reverse:false};
  const save={kind:'preferences',id:'preferences',op:'save',version:0,fields:{filters:[filter]}};
  f.store.write(a,save);
  f.store.write(a,{...save,version:1,fields:{timezone:'Asia/Shanghai'}});
  const db=f.restart();
  assert.deepEqual(db.read(a).items[0].fields,{filters:[filter],timezone:'Asia/Shanghai'});
  assert.deepEqual(db.read(b).items,[]);
  assert.throws(()=>db.write(b,{...save,fields:{filters:[{...filter,sort:'bad'}]}}),/invalid/);
});

test('school source selection is account-scoped, persistent and rejects arbitrary URLs',t=>{
  const f=fixture(t);
  const settings={kind:'preferences',id:'preferences',op:'save',version:0,fields:{publicSources:['troy-board']}};
  f.store.write(a,settings);
  const db=f.restart();
  assert.deepEqual(db.read(a).items[0].fields,settings.fields);
  assert.equal(db.read(b).items.length,0);
  assert.throws(()=>db.write(b,{...settings,fields:{publicSources:['https://invalid.example/test.ics']}}),/invalid/);
});