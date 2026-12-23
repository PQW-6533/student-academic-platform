import test from 'node:test';
import assert from 'node:assert/strict';
import {build,metadata,compareRelease,releaseChecker} from '../lib/version.js';
import {readFileSync} from 'node:fs';

test('version metadata is restricted to public fields, with safe missing values',()=>{
  const pkg=JSON.parse(readFileSync(new URL('../package.json',import.meta.url)));
  assert.equal(build.version,pkg.version);
  assert.deepEqual(metadata('1.0.0',{branch:'/home/user',commit:'secret',builtAt:'tomorrow',TOKEN:'secret'}),
    {version:'1.0.0',commit:null,branch:null,builtAt:null});
  const fields={branch:'feature/example',commit:'f'.repeat(40),builtAt:'2026-01-01T00:00:00.000Z'};
  assert.deepEqual(metadata('1.2.3',fields),{version:'1.2.3',...fields});
});
test('updates compare stable numeric versions and reject incomplete responses',()=>{
  const check=tag_name=>compareRelease('1.9.2',{tag_name}).update;
  assert.equal(check('v1.10.0'),true);
  assert.equal(check('1.9.2'),false);
  assert.equal(check('1.9.1'),false);
  for(const tag of ['main','v2.0.0-beta','1.01.0',null]) assert.equal(check(tag),null);
  assert.equal(compareRelease('1.0.0',{tag_name:'2.0.0',draft:true}).update,null);
});
test('release check coalesces requests, bounds responses and caches outages briefly',async()=>{
  let calls=0,time=0;
  const check=releaseChecker(async(url,options)=>{
    assert.equal(url,'https://api.github.com/repos/PQW-6533/student-academic-platform/releases/latest');
    assert.deepEqual(Object.keys(options.headers),['User-Agent']);
    if(++calls===1) throw Error('private');
    if(calls===2) return new Response(' '.repeat(140000)+'{"tag_name":"v9.0.0"}');
    return Response.json({tag_name:'v9.0.0'});
  },()=>time);
  assert.deepEqual(await check(),{latest:null,update:null});
  await check();
  assert.equal(calls,1);
  time+=900001;
  assert.equal((await check()).update,null);
  time+=900001;
  const values=await Promise.all([check(),check()]);
  assert.ok(values.every(r=>r.update===true));
  time+=3600000;
  await check();
  assert.equal(calls,3);
});
