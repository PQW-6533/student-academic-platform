// Commit demo changes first, then stamp that clean revision for static hosting.
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';

const files=["demo.html","style.css","academic.js","grade-lab.js","school-days.js","demo/ui.js","demo/planner.js","demo/scenario.js","demo/providers.js","demo/files.js","demo/demo.css","demo/ical.min.js"];
const stamp=/<footer id="demo-build".*?<\/footer>\n/;
const file=name=>new URL('../docs/'+name,import.meta.url);
export function demoDigest() {
  const hash=createHash('sha256');
  for(const name of files) {
    const source=readFileSync(file(name),'utf8').replaceAll('\r\n','\n');
    hash.update(name+'\0').update(name==='demo.html'?source.replace(stamp,''):source);
  }
  return hash.digest('hex');
}
export function footer(version,commit,time) {
  if(!/^\d+\.\d+\.\d+$/.test(version) || !/^[0-9a-f]{40}$/.test(commit)) throw Error('Expected a demo version and full Git revision');
  return `<footer id="demo-build" class="container hint" data-digest="${demoDigest()}">Competition demo / 演示版 v${version} · <a target="_blank" rel="noreferrer" href="https://github.com/PQW-6533/student-academic-platform/commit/${commit}">${commit.slice(0,9)}</a> · <time>${time}</time></footer>`;
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
  if(git('status','--porcelain','--','docs')) throw Error('Commit demo changes first');
  const line=footer(process.argv[2],git('rev-parse','HEAD'),new Date().toISOString());
  const html=file('demo.html');
  writeFileSync(html,readFileSync(html,'utf8').replace(stamp,'').replace('</body>',line+'\n</body>'));
}
