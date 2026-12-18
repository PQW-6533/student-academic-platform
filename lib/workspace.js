// Only personal fields live here. Credentials, provider snapshots and document links stay outside SQLite.
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export class WorkspaceError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
  }
}
function requireValue(ok, code = 'invalid') {
  if (!ok) throw new WorkspaceError(400, code);
}
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = v => typeof v === 'string' && !v.includes('\0');
const title = v => text(v) && v.trim().length > 0;
const bool = v => typeof v === 'boolean';
const optional = test => v => v === null || test(v);
const number = v => Number.isFinite(v) && v >= 0;
const percent = optional(v => number(v) && v <= 100);
const color = optional(v => text(v) && /^#[a-f0-9]{6}$/i.test(v));
const oneOf = (...values) => v => values.includes(v);
const instant = v => Number.isSafeInteger(v) && v >= -62135596800000 && v < 253402300800000;
const day = v => text(v) && /^\d{4}-\d\d-\d\d$/.test(v) && instant(Date.parse(v)) &&
  new Date(v).toISOString().slice(0, 10) === v;
const time = v => day(v) || instant(v);
function timezone(v) {
  if (!title(v)) return false;
  try { new Intl.DateTimeFormat('en', { timeZone: v }); return true; } catch { return false; }
}
function external(key, kind) {
  if (!text(key) || !key.startsWith('ext:')) return false;
  try {
    const parts = JSON.parse(key.slice(4));
    return Array.isArray(parts) && parts.length === 5 && parts.every(text) && parts[2] === kind &&
      title(parts[0]) && title(parts[1]) && title(parts[4]) && key === 'ext:' + JSON.stringify(parts);
  } catch { return false; }
}
const reference = kind => optional(key => external(key, kind) || (text(key) && /^local:[a-f0-9-]{36}$/.test(key)));
const scale = oneOf('low', 'normal', 'high');
const common = { title, description: text, notes: text, archived: bool };
const filterRules = {
  name:v=>title(v) && v.length<=80, query:v=>text(v) && v.length<=500,
  status:oneOf('todo','upcoming','soon','recent','missing','done','all','day'),
  day:optional(instant), course:v=>text(v) && v.length<=1000,
  sort:oneOf('auto','deadline','priority','course','difficulty','workload','completion'),
  reverse:bool, pinned:bool, priority:v=>v==='' || scale(v), difficulty:v=>v==='' || scale(v),
};
function filters(list) {
  const keys=Object.keys(filterRules);
  return Array.isArray(list) && list.length<=50 && list.every(f=>object(f) &&
    Object.keys(f).length===keys.length && keys.every(k=>Object.hasOwn(f,k) && filterRules[k](f[k])) &&
    (f.status!=='day' || f.day!=null)) && new Set(list.map(f=>f.name)).size===list.length;
}
const schemas = {
  course: { ...common, color, order: Number.isSafeInteger, importance: scale, target: percent, estimate: percent },
  assignment: {
    ...common, courseKey: reference('course'), type: title, dueAt: optional(time), startAt: optional(time),
    priority: scale, difficulty: scale, estimatedMinutes: optional(number), remainingMinutes: optional(number),
    pinned:bool, completed: optional(bool), subtasks: v => Array.isArray(v) && v.every(s =>
      object(s) && title(s.title) && bool(s.done) && Object.keys(s).length === 2),
  },
  event: {
    title, description: text, courseKey: reference('course'), assignmentKey: reference('assignment'),
    type: oneOf('event','study','exam','project'), startAt: time, endAt: time, allDay: bool,
    timezone, color, completed: bool,
  },
  preferences: { filters,
    publicSources: v=>Array.isArray(v) && new Set(v).size===v.length &&
      v.every(oneOf('troy-district','troy-board','troy-high','troy-activities')),
    view: oneOf('month','week','day'), timezone, weekStart: oneOf(0,1) },
};

function validate(kind, fields, imported, ical) {
  requireValue(object(fields));
  const schema = schemas[kind];
  for (const [name, value] of Object.entries(fields)) {
    requireValue(Object.hasOwn(schema, name) && schema[name](value));
  }
  if (!imported && kind !== 'preferences') requireValue(title(fields.title));
  if (kind === 'event') {
    const valid = fields.allDay ? day : instant;
    requireValue(bool(fields.allDay) && valid(fields.startAt) && valid(fields.endAt) &&
      (fields.startAt < fields.endAt || (ical && !fields.allDay && fields.startAt === fields.endAt)) &&
      timezone(fields.timezone), 'range');
    if (ical && ical.extra.some(p=>p[0]!=='status')) requireValue(fields.allDay===ical.allDay,'range');
  }
  if (kind === 'assignment' && fields.startAt != null && fields.dueAt != null) {
    const date = v => typeof v === 'string' ? v : new Date(v).toLocaleDateString('sv-SE', {timeZone:'America/Detroit'});
    requireValue(typeof fields.startAt === typeof fields.dueAt ? fields.startAt <= fields.dueAt :
      date(fields.startAt) <= date(fields.dueAt), 'range');
  }
}

export const ownerKey = (username, uid) => createHash('sha256').update(JSON.stringify([username, String(uid)])).digest('hex');

export function openWorkspace(file = path.resolve('data', 'workspace.sqlite')) {
  fs.mkdirSync(path.dirname(file), {recursive:true, mode:0o700});
  // Create with owner-only permissions before SQLite creates any journals.
  if (!fs.existsSync(file)) fs.closeSync(fs.openSync(file, 'wx', 0o600));
  const db = new DatabaseSync(file);
  function transaction(fn, write = true) {
    db.exec(write ? 'BEGIN IMMEDIATE' : 'BEGIN');
    try {
      const value = fn();
      db.exec('COMMIT');
      return value;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  try {
    db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA secure_delete=ON;');
    transaction(() => {
      const version = db.prepare('PRAGMA user_version').get().user_version;
      if (version === 1) return;
      if (version !== 0 || db.prepare('SELECT 1 FROM sqlite_master LIMIT 1').get()) throw Error('Unknown workspace schema');
      db.exec(`
        CREATE TABLE owners (owner TEXT PRIMARY KEY, version INTEGER NOT NULL DEFAULT 0) STRICT;
        CREATE TABLE items (
          owner TEXT NOT NULL REFERENCES owners(owner) ON DELETE CASCADE,
          id TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('course','assignment','event','preferences')),
          fields TEXT NOT NULL CHECK(json_valid(fields)), modified INTEGER NOT NULL,
          local_course TEXT, local_assignment TEXT,
          PRIMARY KEY(owner,id),
          FOREIGN KEY(owner,local_course) REFERENCES items(owner,id),
          FOREIGN KEY(owner,local_assignment) REFERENCES items(owner,id)
        ) STRICT;
        CREATE INDEX by_course ON items(owner,local_course);
        CREATE INDEX by_assignment ON items(owner,local_assignment);
        CREATE INDEX by_kind ON items(owner,kind);
        PRAGMA user_version=1;
      `);
    });
  } catch (error) { db.close(); throw error; }

  const version = owner => db.prepare('SELECT version FROM owners WHERE owner=?').get(owner)?.version ?? 0;
  const snapshot = owner => ({
    version: version(owner),
    items: db.prepare('SELECT id,kind,fields,modified FROM items WHERE owner=? ORDER BY id').all(owner)
      .map(row => ({...row, fields:JSON.parse(row.fields)})),
  });
  function saved(owner,id) {
    const row = db.prepare('SELECT fields FROM items WHERE owner=? AND id=?').get(owner,id);
    return row ? JSON.parse(row.fields) : {};
  }
  function apply(owner, body, subject, metadata) {
    const {op, kind} = body;
    let fields = body.fields;
    requireValue(text(kind) && Object.hasOwn(schemas, kind) && ['create','save','delete','reset'].includes(op));
    const id = op === 'create' ? 'local:' + randomUUID() : body.id;
    requireValue(title(id));
    const imported = external(id, kind) && ['course','assignment'].includes(kind);
    // A client may name an imported item, never a different provider account.
    // Server routes supply the authenticated subject, including for resets.
    function checkSubject(key) {
      if (!subject || !key?.startsWith('ext:')) return;
      const [provider,uid] = JSON.parse(key.slice(4));
      requireValue(provider === subject.provider && uid === subject.uid, 'reference');
    }
    if (imported) checkSubject(id);
    const find = key => db.prepare('SELECT kind FROM items WHERE owner=? AND id=?').get(owner,key)?.kind;
    const existing = find(id);
    if (kind === 'preferences') requireValue(id === 'preferences' && op === 'save');
    else if (imported) requireValue(op === 'save' || op === 'reset');
    else if (op !== 'create' && (existing !== kind || !id.startsWith('local:'))) throw new WorkspaceError(404,'missing');
    requireValue(op !== 'reset' || imported);
    db.prepare('INSERT OR IGNORE INTO owners(owner) VALUES (?)').run(owner);
    if (op === 'delete' || op === 'reset') {
      if (db.prepare('SELECT 1 FROM items WHERE owner=? AND (local_course=? OR local_assignment=?)').get(owner,id,id)) {
        throw new WorkspaceError(409,'linked');
      }
      db.prepare('DELETE FROM items WHERE owner=? AND id=?').run(owner,id);
    } else {
      const ical = kind==='event' && (metadata ?? saved(owner,id).ical);
      validate(kind, fields, imported, ical);
      if (ical) fields={...fields,ical};
      if (kind === 'preferences') fields = {...saved(owner,id),...fields};
      function local(key, target) {
        checkSubject(key);
        if (!key?.startsWith('local:')) return null;
        requireValue(find(key) === target, 'reference');
        return key;
      }
      db.prepare(`INSERT INTO items(owner,id,kind,fields,modified,local_course,local_assignment)
        VALUES(?,?,?,?,?,?,?) ON CONFLICT(owner,id) DO UPDATE SET fields=excluded.fields,
        modified=excluded.modified,local_course=excluded.local_course,local_assignment=excluded.local_assignment`)
        .run(owner,id,kind,JSON.stringify(fields),Date.now(),local(fields.courseKey,'course'),local(fields.assignmentKey,'assignment'));
    }
    return id;
  }

  function mutate(owner,body,subject) {
    if (version(owner) !== body.version) throw new WorkspaceError(409,'stale');
    let changed;
    if (body.op==='bulk') {
      const {ids,fields} = body;
      requireValue(Array.isArray(ids) && ids.length>0 && ids.length<=1000 &&
        ids.every(title) && new Set(ids).size===ids.length && object(fields) &&
        Object.keys(fields).length>0 && Object.keys(fields).every(k=>['completed','archived','pinned','priority'].includes(k)));
      for (const id of ids) {
        apply(owner,{op:'save',kind:'assignment',id,fields:{...saved(owner,id),...fields}},subject);
      }
      changed=ids.length;
    } else changed=apply(owner,body,subject);
    db.prepare('UPDATE owners SET version=version+1 WHERE owner=?').run(owner);
    return {...snapshot(owner),changed};
  }
  return {
    read: owner => transaction(() => snapshot(owner),false),
    write: (owner, body, subject) => transaction(() => mutate(owner,body,subject)),
    importEvents: (owner, events, expected) => transaction(() => {
      if (version(owner)!==expected) throw new WorkspaceError(409,'stale');
      for (const {fields,ical} of events) apply(owner,{op:'create',kind:'event',fields},null,ical);
      if (events.length) db.prepare('UPDATE owners SET version=version+1 WHERE owner=?').run(owner);
      return {...snapshot(owner),changed:events.length};
    }),
    erase: owner => transaction(() => db.prepare('DELETE FROM owners WHERE owner=?').run(owner)),
    close: () => db.close(),
  };
}

let instance;
export const workspace = () => instance ??= openWorkspace();
