#!/bin/sh
# Run from the repository root. No host data mounts or external service access.
set -eu
image=$(docker build --quiet .)
docker run --rm --network none --read-only --cap-drop ALL --security-opt=no-new-privileges -i "$image" node --input-type=module - "$(git rev-parse HEAD 2>/dev/null || true)" <<'JS'
import assert from 'node:assert/strict';
import {openWorkspace,ownerKey} from './lib/workspace.js';
import {DatabaseSync,backup} from 'node:sqlite';
import {copyFileSync,constants} from 'node:fs';
import {handle} from './server.js';
assert.equal(typeof handle,'function');
const {build}=await import('./lib/version.js');
assert.match(build.version,/^\d+\.\d+\.\d+$/);
assert.ok(Number.isFinite(Date.parse(build.builtAt)));
assert.equal(build.commit,process.argv[2] || null);
assert.equal(process.getuid(),1000);
const owner=ownerKey('fixture',1);
const file='/app/data/workspace.sqlite', restored='/app/data/restored.sqlite';
const original=openWorkspace();
const course=original.write(owner,{version:0,kind:'course',op:'create',fields:{title:'Sample'}}).changed;
original.write(owner,{version:1,kind:'assignment',op:'create',fields:{title:'Test',courseKey:course}});
original.close();
const db = new DatabaseSync(file,{readOnly:true});
await backup(db,'/app/data/backup.sqlite');
db.close();
copyFileSync('/app/data/backup.sqlite',restored,constants.COPYFILE_EXCL);
const check = new DatabaseSync(restored,{readOnly:true});
assert.equal(check.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
assert.equal(check.prepare('PRAGMA user_version').get().user_version,1);
assert.equal(check.prepare('PRAGMA foreign_key_check').all().length,0);
check.close();
const recovered = openWorkspace(restored);
assert.equal(recovered.read(owner).items.length,2);
assert.equal(recovered.read(ownerKey('fixture',2)).items.length,0);
assert.throws(()=>recovered.write(owner,{version:2,op:'delete',kind:'course',id:course}),/linked/);
recovered.write(owner,{version:2,op:'save',kind:'course',id:course,fields:{title:'Restored'}});
assert.equal(recovered.read(owner).version,3);
recovered.close();
console.log('PASS',process.version,'non-root Docker SQLite backup, restore, integrity, foreign keys, isolation and subsequent write');
JS

# The same drill for accounts, encrypted keys, sessions and document links (data/app.sqlite).
docker run --rm --network none --read-only --cap-drop ALL --security-opt=no-new-privileges -e SAP_ROOT=/app -i "$image" node --input-type=module < scripts/check-account-recovery.mjs
