import test from 'node:test';
import assert from 'node:assert/strict';
import { Schoology } from '../lib/schoology.js';
import { submitOnce } from '../lib/submission.js';
const client = new Schoology('synthetic', 'demo');
const rev = { uid: 9, revision_id: 7, draft: 0, late: 1 };
for (const [name, receipt, before, after, ok] of [
  ['new', [rev], [], [rev], true], ['empty', undefined, [], [rev], false],
  ['old', [rev], [rev], [rev], false], ['draft', [{...rev,draft:1}], [], [rev], false],
  ['other user', [{...rev,uid:8}], [], [rev], false], ['not found', [rev], [], [], false],
  ['lost reply', null, [], [], false]
]) test('submission ' + name, async () => {
  let calls = 0;
  const result = await submitOnce({me: async()=>({uid:9}),submissions:async()=>calls ? after : before},
    '1','2', async()=>{calls++; if(receipt===null) throw Error(); return {revision:receipt};}, ()=>true);
  assert.equal(calls,1);
  assert.equal(result.ok,ok);
  assert.equal(result.late,ok ? true : null);
});
for (const location of ['http://api.schoology.com/file','https://other.invalid/file'])
  test('refuse ' + location, async t=>{
    const spy=t.mock.method(global,'fetch',async()=>new Response(null,{status:302,headers:{location}}));
    await assert.rejects(client.get('/x'),/Untrusted/);
    assert.equal(spy.mock.callCount(),1);
  });
test('approved external upload is unsigned',async t=>{
  process.env.SCHOOLOGY_UPLOAD_ORIGINS='https://files.invalid';
  t.after(()=>delete process.env.SCHOOLOGY_UPLOAD_ORIGINS);
  t.mock.method(global,'fetch',async(url,opt)=>{
    if(url.endsWith('/upload')) return Response.json({id:4,upload_location:'https://files.invalid/a'});
    assert.equal(opt.headers.Authorization,undefined);
    return new Response(null,{status:204});
  });
  assert.equal(await client.uploadFile('a',Buffer.from('text')),'4');
});
test('POST is never replayed, even on a trusted redirect',async t=>{
  const stub=t.mock.method(global,'fetch',async()=>new Response(null,{status:307,headers:{location:'/same'}}));
  await assert.rejects(client.submitText(1,2,'example'));
  assert.equal(stub.mock.callCount(),1);
});
test('303 drops content, signs only an approved target',async t=>{
  let calls=0;
  t.mock.method(global,'fetch',async(url,opt)=>{
    if(!calls++)return new Response(null,{status:303,headers:{location:'/v1/receipt'}});
    assert.equal(opt.method,'GET');
    assert.equal(opt.body,undefined);
    assert.ok(opt.headers.Authorization);
    return Response.json({revision:[rev]});
  });
  assert.deepEqual((await client.submitText(1,2,'demo')).revision,[rev]);
});
test('redirect loop bounded and expired budget makes no request',async t=>{
  const stub=t.mock.method(global,'fetch',async()=>new Response(null,{status:302,headers:{location:'/repeat'}}));
  const c=new Schoology('demo','demo');
  await assert.rejects(c.get('/x'),/Too many/);
  c.deadline=0;
  await assert.rejects(c.get('/x'),/timed out/);
  assert.equal(stub.mock.callCount(),5);
});
test('upstream body is absent from errors',async t=>{
  t.mock.method(global,'fetch',async()=>new Response('synthetic-marker',{status:503}));
  await assert.rejects(client.get('/x'),err=>err.status===503 && !err.message.includes('marker'));
});
test('revoked session blocks write',async()=>{
  let writes=0;
  const result=await submitOnce({me:async()=>({uid:9}),submissions:async()=>[]},'1','2',()=>writes++,()=>null);
  assert.equal(writes,0);
  assert.equal(result.ok,false);
});

test('array-shaped identity and receipt fields cannot confirm a submission', async () => {
  const c = new Schoology('demo', 'demo');
  c.get = async () => ({uid: [9]});
  await assert.rejects(c.me(), /identity/);
  let sent = false;
  const bad = { ...rev, revision_id: [7] };
  const result = await submitOnce({
    me: async () => ({uid: 9}),
    submissions: async () => sent ? [rev] : [],
  }, '1', '2', async () => {
    sent = true;
    return {revision: [bad]};
  }, () => true);
  assert.equal(result.ok, false);
});
