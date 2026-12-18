import http from 'node:http';
import test from 'node:test';
import assert from 'node:assert/strict';
import {handle} from '../server.js';

// Only the local, public static/config routes are used here.
test('HTTP smoke test for dashboard and classic, including referenced assets',async t=>{
  const server=http.createServer(handle);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>{server.close();server.closeAllConnections();});
  const base='http://127.0.0.1:'+server.address().port;
  for(const path of ['/','/classic/']){
    const page=await fetch(base+path);
    assert.equal(page.status,200);
    const html=await page.text();
    assert.match(html,/client\.js/);
    for(const [,src] of html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)){
      const url=new URL(src,page.url);
      assert.equal(url.origin,base);
      const asset=await fetch(url);
      assert.equal(asset.status,200);
      assert.match(asset.headers.get('content-type'),/^text\/(javascript|css)/);
      await asset.text();
    }
  }
  const config=await fetch(base+'/api/config');
  assert.equal(config.headers.get('cache-control'),'no-store');
  assert.equal(typeof (await config.json()).schoologySignIn,'boolean');
});
