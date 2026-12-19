import test,{after,beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const cwd=process.cwd();
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sap-'));
process.chdir(dir);
after(()=>{process.chdir(cwd);fs.rmSync(dir,{recursive:true,force:true});});
fs.mkdirSync('docs');
fs.writeFileSync('docs/main.html','test');
fs.writeFileSync('docs-other','private');
fs.symlinkSync('../docs-other','docs/link');
const {handle}=await import('../server.js');
const auth=await import('../lib/auth.js');
const vault=await import('../lib/vault.js');
const store=await import('../lib/store.js');
const records=await import('../lib/records.js');
const {appDb}=await import('../lib/db.js');
const keyBox=(u)=>appDb().prepare('SELECT box FROM keyfiles WHERE username=?').get(u)?.box;
const creds={key:'synthetic',secret:'synthetic'};
let caseNumber = 0;
beforeEach(() => {
  const username = 'fixture-' + (++caseNumber);
  store.putUser(username,{uid:9});
  token = auth.newSession(username,creds);
  grades = 0;
  outage = false;
  posts = 0;
});
let token;
let posts=0, grades=0, outage=true, answer;
global.fetch=async(url,opt)=>{
  assert.ok(opt.signal);
  const p=new URL(url).pathname;
  if(p.endsWith('/me'))return Response.json({uid:9});
  if(p.endsWith('/grades')){
    grades++;
    if(outage)return new Response('sensitive-marker',{status:503});
    return Response.json({section:[]});
  }
  if(p.endsWith('/sections'))return Response.json({section:[]});
  if(p.endsWith('/create')){
    posts++;
    answer=JSON.parse(opt.body).body;
    return Response.json({});
  }
  if(p.endsWith('/9'))return Response.json({revision:[]});
  throw Error('unexpected mock route');
};
async function call(method,url,body,owner=token) {
  const chunks=Array.isArray(body)?body:body?[Buffer.from(JSON.stringify(body))]:[];
  const req=Object.assign(Readable.from(chunks),{method,url,socket:{remoteAddress:'local'},headers:{authorization:'Bearer '+owner}});
  let status,data;
  await handle(req,{writeHead(n){status=n;},end(raw){data=Buffer.isBuffer(raw)?raw.toString():JSON.parse(raw);}});
  return {status,data};
}
test('bad URLs and external paths fail, next request succeeds',async()=>{
  for(const url of ['http://[','/%zz','/link','/..%2fdocs-other']){
    assert.ok([400,403].includes((await call('GET',url)).status));
  }
  assert.deepEqual(await call('GET','/'),{status:200,data:'test'});
});
test('registration, encrypted vault, login and logout',async()=>{
  const user={username:'sample',password:'temporary'};
  const r=await call('POST','/api/users',{...user,...creds});
  assert.equal(r.status,201);
  assert.deepEqual(vault.unlockKeys('sample',user.password),creds);
  assert.equal(vault.unlockKeys('sample','wrong'),null);
  assert.ok(keyBox('sample') && !keyBox('sample').includes(creds.key));
  token=r.data.token;
  await call('POST','/api/logout');
  assert.equal((await call('GET','/api/me/summary')).status,401);
  token=(await call('POST','/api/login',user)).data.token;
  assert.ok(token);
});
test('partial is visible and not cached, successful refresh is cached',async()=>{
  const url='/api/me/summary';
  outage=true;
  const first=await call('GET',url);
  assert.equal(first.data.sync.complete,false);
  assert.ok(!JSON.stringify(first).includes('sensitive-marker'));
  outage=false;
  const pair=await Promise.all([call('GET',url),call('GET',url)]);
  assert.ok(pair.every(r=>r.data.sync.complete));
  await call('GET',url);
  assert.equal(grades,2);
});
test('UTF-8 split at every byte, no unverified success and no replay',async()=>{
  const text='中文😄';
  const bytes=Buffer.from(JSON.stringify({text,sectionId:1,assignmentId:2}));
  const r=await call('POST','/api/me/submit',Array.from(bytes,x=>Buffer.of(x)));
  assert.equal(answer,text);
  assert.equal(posts,1);
  assert.equal(r.status,202);
  assert.equal(r.data.ok,false);
  assert.equal((await call('POST','/api/me/submit',[Buffer.of(255)])).status,400);
});
test('newer failed sync leaves the previous snapshot stale',async()=>{
  const url='/api/me/summary';
  await call('GET',url);
  outage=true;
  const refresh=await call('GET',url+'?refresh=1');
  assert.ok(refresh.data.sync.lastSuccess);
  assert.equal((await call('GET',url)).data.sync.complete,false);
  outage=false;
});
test('failed account update restores encrypted bytes',()=>{
  vault.lockKeys('sample','original',creds);
  const previous=keyBox('sample');
  assert.throws(()=>vault.saveAccountKeys('sample','new-password',creds,()=>{throw Error('write failed');}));
  assert.equal(keyBox('sample'),previous);
});
test('unused for 60 days: signed out, not a day earlier',t=>{
  const req={headers:{authorization:'Bearer '+auth.newSession('demo',creds)}};
  const base=Date.now();
  const id=auth.sessionId(req);
  let days=59;
  t.mock.method(Date,'now',()=>base+days*86400000);
  assert.ok(auth.sessionActive(id,'demo'));
  days=61;
  assert.equal(auth.sessionUser(req),null);
});
test('refresh is limited',async()=>{
  let response;
  for(let i=0;i<13;i++)response=await call('GET','/api/me/summary?refresh=1');
  assert.equal(response.status,429);
});
test('used sessions keep renewing past 60 days; unused ones end',t=>{
  const base=Date.now();
  let days=0;
  t.mock.method(Date,'now',()=>base+days*86400000);
  const session=()=>({headers:{authorization:'Bearer '+auth.newSession('demo',creds)}});
  const idle=session(),active=session();
  for(days=0;days<=500;days+=30)assert.ok(auth.sessionUser(active));
  assert.equal(auth.sessionUser(idle),null);
});
test('sessions from the one-year rule end 60 days after their last visit',()=>{
  const file='data/sessions.json', day=86400000;
  const make=(visited)=>{
    const req={headers:{authorization:'Bearer '+auth.newSession('demo',creds)}};
    const all=records.readRecords(file), s=all[auth.sessionId(req)];
    s.exp=s.until=Date.now()+(365-visited)*day;
    records.writeRecords(file,all);
    return req;
  };
  const stale=make(70);
  assert.equal(auth.sessionUser(stale),null);
  const recent=make(20);
  assert.ok(auth.sessionActive(auth.sessionId(recent),'demo'));
  const left=(records.readRecords(file)[auth.sessionId(recent)].exp-Date.now())/day;
  assert.ok(left>39 && left<=40,'converted once: '+left);
  assert.ok(auth.sessionUser(recent));
});
test('confirmed file revision, manual check and no duplicate concurrent writes', async t => {
  const revision = {revision_id:22,uid:9,draft:0,late:0};
  let release;
  const gate = new Promise(done=>{release=done;});
  let wrote = false;
  const writes = [];
  t.mock.method(global,'fetch',async(url,opt)=>{
    if (url.endsWith('/me')) return Response.json({uid:9});
    if (url.endsWith('/file')) {
      writes.push(JSON.parse(opt.body));
      await gate;
      wrote = true;
      return Response.json({revision:[revision]});
    }
    return Response.json({revision:wrote?[revision]:[]});
  });
  store.putUser('alias', {uid:'9'});
  const alias = auth.newSession('alias', creds);
  const submit=owner=>call('POST','/api/me/submit',{sectionId:5,assignmentId:8,fileIds:[7]},owner);
  const first=submit();
  await new Promise(resolve=>setImmediate(resolve));
  const second=await submit();
  const otherLogin=await submit(alias);
  release();
  assert.equal(otherLogin.status,409);
  assert.equal(second.status,409);
  assert.equal((await first).data.status,'confirmed');
  assert.deepEqual(writes,[{'file-attachment':{id:['7']}}]);
  const check=await call('GET','/api/me/submission?sectionId=5&assignmentId=8');
  assert.equal(check.data.confirmed,true);
});
test('late summary discarded after logout',async t=>{
  const owner=auth.newSession('sample',creds);
  const other={username:'other',password:'temporary',...creds};
  const key=(await call('POST','/api/users',other)).data.token;
  assert.ok(key);
  let release;
  const gate=new Promise(done=>{release=done;});
  const original=global.fetch;
  t.mock.method(global,'fetch',async(...args)=>{await gate;return original(...args);});
  const pending=call('GET','/api/me/summary',null,key);
  await call('POST','/api/logout',null,key);
  release();
  assert.equal((await pending).status,401);
  assert.ok(auth.sessionUser({headers:{authorization:'Bearer '+owner}}));
});
test('a damaged old JSON store is never imported or overwritten',()=>{
  const file='data/old-store.json';
  fs.writeFileSync(file,'{invalid');
  assert.throws(()=>records.readRecords(file));
  assert.throws(()=>records.writeRecords(file,{a:1}));
  assert.equal(fs.readFileSync(file,'utf8'),'{invalid');
  fs.writeFileSync(file,JSON.stringify({a:{n:1}}));
  assert.deepEqual({...records.readRecords(file)},{a:{n:1}},'a good file is imported once');
  assert.ok(!fs.existsSync(file) && fs.existsSync(file+'.migrated'),'and kept as a backup');
  assert.throws(()=>appDb().prepare("INSERT INTO records VALUES ('x','y','{bad')").run(),'the database refuses invalid JSON');
});
test('reconnect revokes earlier sessions, delete removes encrypted key',async()=>{
  const user={username:'renew',password:'temporary',...creds};
  const old=(await call('POST','/api/users',user)).data.token;
  const next=(await call('POST','/api/users',user)).data.token;
  assert.equal((await call('GET','/api/me/summary',null,old)).status,401);
  assert.equal((await call('DELETE','/api/me',{password:user.password},next)).status,200);
  assert.equal(vault.hasKeys(user.username),false);
  assert.equal((await call('GET','/api/me/summary',null,next)).status,401);
});

test('a changed Schoology identity blocks summaries, homework and receipt checks', async t => {
  const upstream = t.mock.method(global, 'fetch', async () => Response.json({ uid: 10 }));
  const requests = [
    ['GET', '/api/me/summary'],
    ['GET', '/api/me/submission?sectionId=1&assignmentId=2'],
    ['POST', '/api/me/submit', { sectionId: 1, assignmentId: 2, text: 'sample' }],
    ['POST', '/api/me/upload', [Buffer.from('sample')]],
  ];
  const statuses = [], paths = [];
  for (const args of requests) {
    const before = upstream.mock.callCount();
    statuses.push((await call(...args)).status);
    paths.push(upstream.mock.calls.slice(before).map(c => new URL(c.arguments[0]).pathname));
  }
  assert.deepEqual(statuses, [409, 409, 409, 409]);
  // The summary reads this student's sections/grades alongside /users/me (read-only, thrown away
  // on a mismatch). Homework operations ask /users/me and nothing else.
  assert.ok(paths[0].includes('/v1/users/me'));
  assert.ok(paths[0].every(p => p.startsWith('/v1/users/')));
  assert.deepEqual(paths.slice(1), [['/v1/users/me'], ['/v1/users/me'], ['/v1/users/me']]);
});

test('malformed IDs and ambiguous submissions make no upstream request', async t => {
  const upstream = t.mock.method(global, 'fetch', async () => Response.json({ uid: 9 }));
  for (const fields of [
    { sectionId: [1], text: 'sample' }, { assignmentId: 2 ** 53, text: 'sample' },
    { fileIds: [[1]] }, { fileIds: '1', text: 'sample' }, { fileIds: [1], text: 'sample' },
  ]) {
    const response = await call('POST', '/api/me/submit', { sectionId: 1, assignmentId: 2, ...fields });
    assert.equal(response.status, 400);
  }
  assert.equal(upstream.mock.callCount(), 0);
});

test('an upload checks the saved student before sending the file', async t => {
  const bytes = Buffer.from('demo');
  const upstream = t.mock.method(global, 'fetch', async (url, options) => {
    if (url.endsWith('/me')) return Response.json({ uid: '9' });
    if (url.endsWith('/upload')) return Response.json({ id: 7, upload_location: 'https://api.schoology.com/v1/slot' });
    assert.equal(options.method, 'PUT');
    assert.deepEqual(options.body, bytes);
    return new Response(null, { status: 204 });
  });
  const response = await call('POST', '/api/me/upload', [bytes]);
  assert.equal(response.status, 200);
  assert.equal(response.data.id, '7');
  assert.deepEqual(upstream.mock.calls.map(c => new URL(c.arguments[0]).pathname),
    ['/v1/users/me', '/v1/upload', '/v1/slot']);
});

test('unavailable history reports nothing sent, releases the lock and allows a deliberate retry', async t => {
  let offline = true;
  const original = global.fetch;
  t.mock.method(global, 'fetch', async (url, options) => {
    if (offline && new URL(url).pathname.endsWith('/9')) return new Response('private-marker', { status: 503 });
    return original(url, options);
  });
  const submit = () => call('POST', '/api/me/submit', { sectionId: 1, assignmentId: 2, text: 'demo' });
  const blocked = await submit();
  assert.equal(posts, 0);
  assert.equal(blocked.status, 503);
  assert.equal(blocked.data.status, 'not_sent');
  assert.doesNotMatch(JSON.stringify(blocked), /private-marker/);
  offline = false;
  assert.equal((await submit()).status, 202);
  assert.equal(posts, 1);
});

test('logout during revision lookup prevents submission', async t => {
  const original = global.fetch;
  t.mock.method(global, 'fetch', async (url, options) => {
    if (url.includes('/submissions/')) await call('POST', '/api/logout');
    return original(url, options);
  });
  const r = await call('POST', '/api/me/submit', {sectionId:1, assignmentId:2, text:'demo'});
  assert.equal(posts, 0);
  assert.equal(r.status, 401);
  assert.equal(r.data.code, 'signed_out');
});

test('logout while an upload slot is pending prevents file transfer', async t => {
  const spy = t.mock.method(global, 'fetch', async url => {
    if (url.endsWith('/me')) return Response.json({uid:9});
    await call('POST', '/api/logout');
    return Response.json({id:7, upload_location:'https://api.schoology.com/v1/slot'});
  });
  const response = await call('POST','/api/me/upload',[Buffer.from('demo')]);
  assert.equal(spy.mock.callCount(), 2);
  assert.equal(response.status, 401);
  assert.equal(response.data.code, 'signed_out');
});

test('logout is idempotent and only revokes its own session', async () => {
  const sibling = auth.newSession('fixture-' + caseNumber, creds);
  await call('POST', '/api/logout');
  await call('POST', '/api/logout');
  assert.equal((await call('GET','/api/me/summary')).status, 401);
  assert.equal((await call('GET','/api/me/summary', null, sibling)).status, 200);
});

test('legacy and malformed session expirations fail closed and are pruned', () => {
  const file = 'data/sessions.json';
  const sessions = records.readRecords(file);
  const legacy = Object.values(sessions).find(s => s.username === 'fixture-' + caseNumber);
  delete legacy.until;
  sessions.invalid = null;
  records.writeRecords(file, sessions);
  assert.equal(auth.sessionUser({headers:{authorization:'Bearer ' + token}}), null);
  auth.newSession('valid', creds);
  const kept = records.readRecords(file);
  assert.equal(kept.invalid, undefined);
  assert.ok(!Object.values(kept).some(s => s.username === legacy.username));
});

test('a malformed username cannot sign in or replace another account', async () => {
  const user = {username:'student', password:'temporary', ...creds};
  const first = await call('POST','/api/users',user);
  assert.equal(first.status,201);
  const malformed = {...user, username:['student']};
  assert.equal((await call('POST','/api/login',malformed)).status,401);
  assert.equal((await call('POST','/api/users',malformed)).status,400);
  assert.equal((await call('GET','/api/me/summary',null,first.data.token)).status,200);
});

test('reconnection requires an existing account with a matching student ID', async () => {
  for (const uid of [null, 10, [9]]) {
    store.putUser('retained', {uid});
    const r = await call('POST','/api/users',{username:'retained', password:'temporary', ...creds});
    assert.equal(r.status,409);
    assert.deepEqual(store.getUser('retained'),{uid});
  }
});

test('legacy personal keys migrate without invalidating the existing password', async () => {
  const user = {username:'legacy', password:'temporary'};
  store.putUser(user.username, {uid:9, ...creds, pw:auth.hashPassword(user.password)});
  const login = await call('POST','/api/login',user);
  assert.equal(login.status,200);
  assert.deepEqual(vault.unlockKeys(user.username,user.password),creds);
  const saved = store.getUser(user.username);
  assert.equal(saved.secret,undefined);
  assert.equal(saved.key,undefined);
  assert.equal((await call('POST','/api/login',user)).status,200);
});

test('cached summaries and verified revisions stay with their owner', async t => {
  store.putUser('different', {uid:10});
  const other = auth.newSession('different', {key:'other-fixture',secret:'demo'});
  t.mock.method(global,'fetch',async (url, options) => {
    const uid = options.headers.Authorization.includes('other-fixture') ? 10 : 9;
    const path = new URL(url).pathname;
    if (path.endsWith('/me')) return Response.json({uid});
    if (path.endsWith('/sections')) return Response.json({section:[{id:1}]});
    if (path.endsWith('/grades')) return Response.json({section:[]});
    if (path.endsWith('/assignments')) return Response.json({assignment:[{id:2}]});
    if (path.endsWith('/9')) return Response.json({revision:[{uid,revision_id:1,draft:0}]});
    throw Error('Unexpected route');
  });
  const summary = async owner => (await call('GET','/api/me/summary',null,owner)).data;
  await summary(token);
  const check = await call('GET','/api/me/submission?sectionId=1&assignmentId=2');
  assert.equal(check.data.confirmed, true);
  const theirs = await summary(other);
  const mine = await summary(token);
  assert.equal(theirs.user.uid, 10);
  assert.equal(theirs.assignments[0].submission, 'unknown');
  assert.equal(mine.user.uid, 9);
  assert.equal(mine.assignments[0].submission, 'confirmed');
});

test('workspace follows the signed-in student across devices and logout without calling Schoology',async()=>{
  const url='/api/me/workspace';
  const second=auth.newSession('fixture-'+caseNumber,creds);
  assert.equal((await call('GET',url,null,'invalid')).status,401);
  const body={op:'create',kind:'assignment',version:0,fields:{title:'Revision'}};
  assert.equal((await call('POST',url,body)).status,200);
  await call('POST','/api/logout');
  assert.equal((await call('GET',url)).status,401);
  assert.equal((await call('GET',url,null,second)).data.items[0].fields.title,'Revision');
  assert.equal((await call('POST',url,body,second)).status,409);
  assert.equal(posts,0);
});

const ssoCreds={token:'fixture',tokenSecret:'fixture'};
const space='/api/me/workspace';
const task={op:'create',kind:'assignment',version:0,fields:{title:'Private work'}};

test('OAuth deletion requires explicit confirmation and erases only the authenticated workspace across devices',async t=>{
  const offline=t.mock.method(global,'fetch',async()=>{ throw Error('offline'); });
  const login=()=>auth.newSession('schoology:9',ssoCreds);
  const first=login(), second=login(), unrelated=auth.newSession('schoology:10',ssoCreds);
  assert.deepEqual((await call('GET','/api/me/account',null,first)).data,{username:'schoology:9',method:'oauth'});
  for (const session of [first,unrelated,token]) {
    assert.equal((await call('POST',space,task,session)).status,200);
    assert.equal((await call('POST','/api/me/links',{sectionId:1,assignmentId:2,url:'https://example.invalid/'},session)).status,200);
  }
  const preferences={op:'save',version:1,kind:'preferences',id:'preferences',fields:{timezone:'UTC'}};
  assert.equal((await call('POST',space,preferences,second)).status,200);
  assert.equal((await call('POST',space,preferences,first)).status,409);
  for (const body of [{},{password:'DELETE'},{confirm:true}]) {
    assert.equal((await call('DELETE','/api/me',body,first)).status,400);
  }
  assert.equal((await call('GET',space,null,second)).data.items.length,2);
  // Naming another student in the body is refused outright (unknown fields), and changes nothing.
  assert.equal((await call('DELETE','/api/me',{confirm:'DELETE',username:'schoology:10',uid:10},first)).status,400);
  assert.equal((await call('GET',space,null,second)).data.items.length,2);
  const deleted=await call('DELETE','/api/me',{confirm:'DELETE'},first);
  assert.deepEqual(deleted.data,{deleted:'schoology:9'});
  for (const session of [first,second]) {
    assert.equal((await call('GET',space,null,session)).status,401);
    assert.equal((await call('POST',space,task,session)).status,401);
  }
  const fresh=login();
  assert.deepEqual((await call('GET',space,null,fresh)).data,{version:0,items:[]});
  assert.deepEqual((await call('GET','/api/me/links',null,fresh)).data.links,{});
  for (const session of [unrelated,token]) {
    assert.equal((await call('GET',space,null,session)).data.items.length,1);
    assert.equal((await call('GET','/api/me/links',null,session)).data.links['1:2'].length,1);
  }
  assert.equal(offline.mock.callCount(),0);
});

test('provider identity is verified independently of the private workspace scope and preserves V1 ownership',async()=>{
  const {resolveAccount}=await import('../lib/account.js');
  const {ownerKey}=await import('../lib/workspace.js');
  const username='fixture-'+caseNumber;
  const manual=resolveAccount({username,creds});
  const oauth=resolveAccount({username:'schoology:9',creds:ssoCreds});
  assert.deepEqual(manual.subject,oauth.subject);
  assert.notEqual(manual.owner,oauth.owner);
  assert.equal(manual.owner,ownerKey(username,9));
  assert.equal(oauth.owner,ownerKey('schoology:9','schoology:9'));
  for(const [user,keys] of [[username,ssoCreds],['schoology:9',creds],['schoology:undefined',ssoCreds],['schoology:9:8',ssoCreds]]) {
    assert.equal((await call('GET',space,null,auth.newSession(user,keys))).status,401);
  }
  const wrong=auth.newSession('schoology:999',ssoCreds);
  assert.equal((await call('GET','/api/me/summary',null,wrong)).status,409);
});

test('workspace rejects external references for another subject or provider, regardless of body owner',async()=>{
  for(const [provider,uid] of [['schoology','99'],['other','9']]){
    const id='ext:'+JSON.stringify([provider,uid,'course','','1']);
    const overlay={op:'save',version:0,kind:'course',id,fields:{title:'custom'}};
    for(const body of [overlay,{...overlay,op:'reset'},{...task,fields:{...task.fields,courseKey:id}}]) {
      assert.equal((await call('POST',space,{...body,uid,owner:'forged'})).data.code,'reference');
    }
  }
  const own={op:'save',version:0,kind:'course',id:'ext:["schoology","9","course","","1"]',fields:{title:'Mine'}};
  assert.equal((await call('POST',space,own)).status,200);
});

test('password remains mandatory and reconnect retains work only until account deletion',async()=>{
  const signup={username:'workspace-user',password:'temporary',...creds};
  const register=async()=>(await call('POST','/api/users',signup)).data.token;
  const initial=await register();
  assert.equal((await call('POST',space,task,initial)).status,200);
  const current=await register();
  assert.equal((await call('GET',space,null,current)).data.items.length,1);
  assert.equal((await call('DELETE','/api/me',{confirm:'DELETE'},current)).status,400);
  assert.equal((await call('DELETE','/api/me',{password:'incorrect'},current)).status,403);
  assert.equal((await call('GET',space,null,current)).data.items.length,1);
  assert.equal((await call('DELETE','/api/me',{password:signup.password},current)).status,200);
  assert.equal(store.getUser(signup.username),null);
  assert.equal(vault.hasKeys(signup.username),false);
  assert.deepEqual((await call('GET',space,null,await register())).data.items,[]);
});

const reads = [
  ['GET', '/api/me/course/materials?section=1'],
  ['GET', '/api/me/assignment/files?sectionId=1&assignmentId=2'],
  ['GET', '/api/me/resources'],
  ['POST', '/api/me/file', { path: 'https://api.schoology.com/v1/attachment/12/source/0a1b.pdf' }],
];
const readMock = (me) => async (url) => {
  const p = new URL(url).pathname;
  if (p.endsWith('/me')) return me();
  if (p.includes('/source/')) return new Response(null, { status: 302, headers: { location: 'https://files-cdn.schoology.com/x' } });
  return Response.json({ total: 0 });
};

test('materials, files and resources return nothing when the Schoology identity changed', async t => {
  t.mock.method(global, 'fetch', readMock(() => Response.json({ uid: 10 })));
  for (const args of reads) {
    const r = await call(...args);
    assert.deepEqual(r, { status: 409, data: { error: 'Account identity changed' } }, args[1]);
  }
});
test('materials, files and resources return nothing when the session ends meanwhile', async t => {
  for (const args of reads) {
    const session = auth.newSession('fixture-' + caseNumber, creds);
    const mock = t.mock.method(global, 'fetch', readMock(async () => {
      await call('POST', '/api/logout', null, session);
      return Response.json({ uid: 9 });
    }));
    assert.equal((await call(...args, ...(args.length === 2 ? [null] : []), session)).status, 401, args[1]);
    mock.mock.restore();
  }
});
test('the identity answer is reused within a session, never across sessions', async t => {
  let asked = 0;
  t.mock.method(global, 'fetch', readMock(() => { asked++; return Response.json({ uid: 9 }); }));
  for (const args of reads) assert.equal((await call(...args)).status, 200, args[1]);
  assert.equal(asked, 1);
  await call(...reads[2], null, auth.newSession('fixture-' + caseNumber, creds));
  assert.equal(asked, 2);
});

test('deleting an account also clears it from the old-format backups', async () => {
  const user = { username: 'leaver', password: 'temporary', ...creds };
  const session = (await call('POST', '/api/users', user)).data.token;
  assert.equal((await call('POST', '/api/me/links', { sectionId: 1, assignmentId: 2, url: 'https://example.invalid/' }, session)).status, 200);
  fs.mkdirSync('data/keys', { recursive: true });
  const linkFile = 'data/' + appDb().prepare("SELECT collection FROM records WHERE collection LIKE 'links/%' AND value LIKE '%example.invalid%'").all().at(-1).collection;
  fs.mkdirSync(path.dirname(linkFile), { recursive: true });
  const kept = { uid: 5, name: 'Stays' };
  fs.writeFileSync('data/users.json.migrated', JSON.stringify({ leaver: { uid: 9, key: 'PLAIN' }, stayer: kept }));
  fs.writeFileSync('data/sessions.json.migrated', JSON.stringify({ a: { username: 'leaver' }, b: { username: 'stayer' } }));
  fs.writeFileSync('data/keys/leaver.enc.migrated', '{}');
  fs.writeFileSync('data/keys/stayer.enc.migrated', '{}');
  fs.writeFileSync(linkFile + '.migrated', '{}');

  // A backup that can't be read stops the deletion instead of claiming success.
  const good = fs.readFileSync('data/sessions.json.migrated');
  fs.writeFileSync('data/sessions.json.migrated', '{broken');
  assert.equal((await call('DELETE', '/api/me', { password: user.password }, session)).status, 500);
  assert.ok(store.getUser('leaver'));
  fs.writeFileSync('data/sessions.json.migrated', good);

  assert.equal((await call('DELETE', '/api/me', { password: user.password }, session)).status, 200);
  assert.deepEqual(JSON.parse(fs.readFileSync('data/users.json.migrated')), { stayer: kept });
  assert.equal(fs.statSync('data/users.json.migrated').mode & 0o777, 0o600);
  assert.deepEqual(JSON.parse(fs.readFileSync('data/sessions.json.migrated')), { b: { username: 'stayer' } });
  assert.ok(!fs.existsSync('data/keys/leaver.enc.migrated') && fs.existsSync('data/keys/stayer.enc.migrated'));
  assert.ok(!fs.existsSync(linkFile + '.migrated'));
  for (const f of ['data/app.sqlite', 'data/app.sqlite-wal'])
    assert.ok(!fs.existsSync(f) || !fs.readFileSync(f).includes('leaver'), f + ' keeps no trace');
});
test('signing in an old plain-text account removes the key from the backup too', async () => {
  store.putUser('veteran', { uid: 9, key: 'PLAINKEY', secret: 'PLAINSECRET', pw: auth.hashPassword('temporary') });
  fs.writeFileSync('data/users.json.migrated', JSON.stringify({ veteran: { uid: 9, key: 'PLAINKEY', secret: 'PLAINSECRET' } }));
  assert.equal((await call('POST', '/api/login', { username: 'veteran', password: 'temporary' })).status, 200);
  assert.ok(!fs.readFileSync('data/users.json.migrated', 'utf8').includes('PLAIN'));
});

test('calendar selection, recurrence identity, replay, local edit/delete and isolation',async()=>{
  const path='/api/me/calendar', ws='/api/me/workspace';
  const vevent=lines=>'BEGIN:VEVENT\nUID:series\nSUMMARY:Quiz\n'+lines+'\nEND:VEVENT\n';
  const first=vevent('DTSTART;VALUE=DATE:20260901\nRRULE:FREQ=DAILY;COUNT=3');
  const moved=vevent('DTSTART;VALUE=DATE:20260905\nRECURRENCE-ID;VALUE=DATE:20260902');
  const source='BEGIN:VCALENDAR\nVERSION:2.0\n'+first+first+moved+'END:VCALENDAR';
  const preview={action:'preview',source};
  const send=(body,session)=>call('POST',path,body,session);
  assert.equal((await send(preview,'bad')).status,401);
  assert.equal((await send({...preview,source:'private-data'})).status,400);
  const result=await send(preview);
  assert.deepEqual(result.data.events.map(e=>e.duplicate),[false,true,false]);
  assert.equal((await call('GET',ws)).data.items.length,0);
  const commit={action:'import',source,selected:[0,1],version:0};
  const saved=await send(commit);
  assert.equal(saved.data.changed,1);
  assert.equal((await send(commit)).status,409);
  assert.equal((await send({...commit,version:1})).data.changed,0);
  const more=await send({...commit,version:1,selected:[0,2]});
  assert.equal(more.data.changed,1);
  assert.equal(more.data.items.length,2);
  const {id,fields}=saved.data.items[0];
  const {ical,...local}=fields;
  const update={op:'save',kind:'event',id,version:2,fields};
  assert.equal((await call('POST',ws,update)).status,400);
  const edit=await call('POST',ws,{...update,fields:{...local,title:'Changed'}});
  assert.deepEqual(edit.data.items.find(i=>i.id===id).fields.ical,ical);
  store.putUser('other-calendar',{uid:8});
  const other=auth.newSession('other-calendar',creds);
  assert.equal((await send(preview,other)).data.events[0].duplicate,false);
  assert.equal((await call('POST',ws,{op:'delete',id,kind:'event',version:0},other)).status,404);
  const request={action:'export',events:[{...local,id}],version:3};
  assert.match((await send(request)).data.ics,/UID:series/);
  const privateRequest={...request,mask:true,events:[{...local,id,title:'Private meeting',description:'Private notes'}]};
  const masked=(await send(privateRequest)).data.ics;
  assert.match(masked,/SUMMARY:Busy\r\n/);
  assert.doesNotMatch(masked,/Private|DESCRIPTION|series/);
  assert.match(masked,/RRULE:/);
  assert.match(masked.replace(/\r\n[ \t]/g,''),/UID:[a-f0-9]{64}@academic\.invalid/);
  assert.match((await send({...privateRequest,language:'zh'})).data.ics,/SUMMARY:忙碌/);
  assert.equal((await send({...privateRequest,mask:'true'})).status,400);
  assert.doesNotMatch((await send({...request,version:0},other)).data.ics,/UID:series/);
  assert.equal((await call('POST',ws,{op:'delete',id,kind:'event',version:3})).data.items.length,1);
  assert.equal(posts,0);
});

test('deadline exports reject stale clients, label conflicts and suppress self-import',async()=>{
  const send=body=>call('POST','/api/me/calendar',body);
  const events=[true,false].map(official=>({id:JSON.stringify(['deadline','task',official]),official,
    kind:'deadline',startAt:official?'2026-12-10':'2026-12-11',timezone:'America/Detroit',title:'Quiz',allDay:true}));
  const request={action:'export',events,version:0};
  assert.equal((await send({...request,version:1})).status,409);
  const {data:{ics:source}}=await send(request);
  assert.match(source,/CATEGORIES:Official deadline/);
  assert.match(source,/CATEGORIES:Personal deadline/);
  const preview=await send({action:'preview',source,deadlines:events.map(e=>e.id)});
  assert.deepEqual(preview.data.events.map(e=>e.duplicate),[true,true]);
});

test('public calendars need no account and expose no configurable proxy or attendance assumption',async()=>{
  const get=p=>call('GET','/api/public/'+p,null,'');
  assert.equal((await get('calendar')).status,200);
  assert.equal((await get('calendar?url=other')).status,400);
  assert.equal((await get('school-day?date=2026-02-30')).status,400);
  const day=await get('school-day?date=2026-12-23');
  assert.equal(day.data.status,'closed');
  assert.equal(day.data.publication.revision,'2026-06-29');
  assert.equal(day.data.evidence[0].name,'winter');
  assert.equal((await get('school-day?date=2031-12-23')).data.status,'unknown');
  assert.equal(day.data.complete,false);
  assert.equal(day.data.emergencyFeedVerified,false);
});
