import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {demoDigest} from '../scripts/stamp-demo.mjs';

test('static demo revision matches its bundled assets',()=>{
  const html=readFileSync(new URL('../docs/demo.html',import.meta.url),'utf8');
  assert.match(html,/demo-build.*commit\/[0-9a-f]{40}/);
  assert.equal(html.match(/data-digest="([^"]+)"/)?.[1],demoDigest(),
    'Commit demo changes and run node scripts/stamp-demo.mjs MAJOR.MINOR.PATCH');
});
