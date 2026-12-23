import {readFileSync} from 'node:fs';

const semver=/^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;
const valid=v=>typeof v==='string' && semver.test(v);
const sha=v=>typeof v==='string' && /^[a-f0-9]{40}$/.test(v);
const branch=v=>typeof v==='string' && /^[A-Za-z0-9][A-Za-z0-9._/-]{0,119}$/.test(v) && !v.includes('..');

export function metadata(version,source={}) {
  return {version:valid(version)?version:null,
    commit:sha(source?.commit)?source.commit:null,
    branch:branch(source?.branch)?source.branch:null,
    builtAt:typeof source?.builtAt==='string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(source.builtAt)
      && Number.isFinite(Date.parse(source.builtAt))?source.builtAt:null};
}
function read(file) {
  try {return JSON.parse(readFileSync(new URL(file,import.meta.url),'utf8'));} catch {return {};}
}
export const build=Object.freeze(metadata(read('../package.json').version,read('../build.json')));

export function compareRelease(current,release) {
  const latest=typeof release?.tag_name==='string'?release.tag_name.replace(/^v/,''):null;
  if(!valid(current) || !valid(latest) || release.draft || release.prerelease) return {latest:null,update:null};
  const parts=current.split('.').map(Number);
  const diff=latest.split('.').map((n,i)=>Number(n)-parts[i]).find(n=>n!==0);
  return {latest,update:(diff??0)>0};
}

// Only an explicit check triggers public GitHub traffic. No incoming headers,
// tokens, query parameters or student information are forwarded.
export function releaseChecker(request=globalThis.fetch,now=Date.now) {
  let cached,expires=0,pending;
  async function check() {
    try {
      const response=await request('https://api.github.com/repos/PQW-6533/student-academic-platform/releases/latest',{
        signal:AbortSignal.timeout(5000),redirect:'error',headers:{'User-Agent':'student-academic-platform'}});
      if(!response.ok) {await response.body?.cancel(); throw Error();}
      let json='';
      const decoder=new TextDecoder();
      for await(const chunk of response.body) {
        json+=decoder.decode(chunk,{stream:true});
        if(json.length>131072) throw Error();
      }
      cached=compareRelease(build.version,JSON.parse(json+decoder.decode()));
    } catch {cached={latest:null,update:null};}
    expires=now()+(cached.latest?21600000:900000);
    return cached;
  }
  return ()=>now()<expires?cached:(pending??=check().finally(()=>{pending=null;}));
}
export const latestRelease=releaseChecker();
