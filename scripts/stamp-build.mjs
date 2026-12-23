import {readFileSync,writeFileSync} from 'node:fs';
import {build,metadata} from '../lib/version.js';

function ref(name) {
  try {return readFileSync('/source/.git/'+name,'utf8').trim();} catch {return '';}
}
const head=ref('HEAD');
const name=head.match(/^ref: refs\/heads\/(.+)$/)?.[1];
const branch=metadata(null,{branch:name}).branch;
const path='refs/heads/'+branch;
const packed=()=>ref('packed-refs').split('\n').find(line=>line.endsWith(' '+path))?.split(' ')[0];
const commit=branch?(ref(path)||packed()):head;
const stamp=metadata(build.version,{
  commit:commit || process.env.BUILD_COMMIT,
  branch:branch || process.env.BUILD_BRANCH,
  builtAt:new Date().toISOString()
});
writeFileSync('build.json',JSON.stringify(stamp));
