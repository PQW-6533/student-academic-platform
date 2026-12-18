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
  assert.ok(!fs.readFileSync('data/keys/sample.enc','utf8').includes(creds.key));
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
  const file='data/keys/sample.enc';
  const previous=fs.readFileSync(file);
  assert.throws(()=>vault.saveAccountKeys('sample','new-password',creds,()=>{throw Error('write failed');}));
  assert.deepEqual(fs.readFileSync(file),previous);
});
test('idle expiry at twelve hours',t=>{
  const req={headers:{authorization:'Bearer '+auth.newSession('demo',creds)}};
  const base=Date.now();
  t.mock.method(Date,'now',()=>base+12*3600000);
  assert.equal(auth.sessionUser(req),null);
});
test('refresh is limited',async()=>{
  let response;
  for(let i=0;i<13;i++)response=await call('GET','/api/me/summary?refresh=1');
  assert.equal(response.status,429);
});
test('absolute and idle expiration',t=>{
  const base=Date.now();
  let hours=0;
  t.mock.method(Date,'now',()=>base+hours*3600000);
  const session=()=>({headers:{authorization:'Bearer '+auth.newSession('demo',creds)}});
  const idle=session(),active=session();
  for(hours=0;hours<168;hours+=6)assert.ok(auth.sessionUser(active));
  assert.equal(auth.sessionUser(active),null);
  assert.equal(auth.sessionUser(idle),null);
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
  const submit=()=>call('POST','/api/me/submit',{sectionId:5,assignmentId:8,fileIds:[7]});
  const first=submit();
  await new Promise(resolve=>setImmediate(resolve));
  const second=await submit();
  release();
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
test('corrupt records are never overwritten',t=>{
  for(const [name,write] of [['users',()=>store.putUser('demo',{})],['sessions',()=>auth.newSession('demo',creds)]]) {
    const file='data/'+name+'.json';
    const prior=fs.readFileSync(file);
    t.after(()=>fs.writeFileSync(file,prior));
    fs.writeFileSync(file,'{invalid');
    assert.throws(write);
    assert.equal(fs.readFileSync(file,'utf8'),'{invalid');
  }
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
  const statuses = [];
  for (const args of requests) statuses.push((await call(...args)).status);
  assert.deepEqual(statuses, [409, 409, 409, 409]);
  assert.deepEqual(upstream.mock.calls.map(c => new URL(c.arguments[0]).pathname),
    requests.map(() => '/v1/users/me'));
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
