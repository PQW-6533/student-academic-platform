// Convert only calendar data. Never execute alarms, dereference URLs or retain participants.
import ICAL from 'ical.js';
import { createHash } from 'node:crypto';
import '../docs/academic.js';
import { WorkspaceError } from './workspace.js';

const { advance, validDay, fromWall, wall, normalize } = globalThis.Academic;
const maxBytes = 512 * 1024;
const maxEvents = 200;
function check(ok) {
  if (!ok) throw new WorkspaceError(400,'calendar');
}
function checked(fn) {
  try { return fn(); }
  catch { throw new WorkspaceError(400,'calendar'); }
}
const windows = new Map(Object.entries({
  'Eastern Standard Time':'America/New_York', 'Central Standard Time':'America/Chicago',
  'Mountain Standard Time':'America/Denver', 'Pacific Standard Time':'America/Los_Angeles',
  'China Standard Time':'Asia/Shanghai', 'GMT Standard Time':'Europe/London',
  'W. Europe Standard Time':'Europe/Berlin', 'India Standard Time':'Asia/Kolkata',
  'Tokyo Standard Time':'Asia/Tokyo', 'AUS Eastern Standard Time':'Australia/Sydney',
}));
function zone(value) {
  const name = windows.get(value) || value;
  check(typeof name==='string' && /^[A-Za-z0-9_+./-]{1,100}$/.test(name));
  return new Intl.DateTimeFormat('en',{timeZone:name}).resolvedOptions().timeZone;
}
function clean(value,limit) {
  check(typeof value==='string' && value.length<=limit && !/[\x00-\x08\x0b-\x1f\x7f]/.test(value));
  return value;
}
function dateValue(prop,fallback) {
  const [,params,type,v] = prop;
  check(typeof v==='string');
  if (type==='date') {
    check(validDay(v) && !params.tzid);
    return {value:v,timezone:fallback,allDay:true};
  }
  check(type==='date-time' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ?$/.test(v));
  const utc = v.endsWith('Z');
  check(!utc || !params.tzid);
  const timezone = utc ? 'UTC' : zone(params.tzid ?? fallback);
  return {value:fromWall(v.replace(/Z$/,''),timezone,'first'),timezone,allDay:false};
}
function durationEnd(value,start) {
  check(typeof value==='string' && /^P[0-9WDTHMS]+$/.test(value));
  const d=ICAL.Duration.fromString(value);
  const days=d.weeks*7+d.days;
  const seconds=d.hours*3600+d.minutes*60+d.seconds;
  check(Number.isSafeInteger(days) && Number.isSafeInteger(seconds) && days+seconds>0);
  if (start.allDay) {
    check(!seconds);
    return advance(start.value,days);
  }
  const local=wall(start.value,start.timezone);
  return fromWall(advance(local.slice(0,10),days)+local.slice(10),start.timezone,'first')+seconds*1000;
}
function recurrence(props,start,fallback) {
  const result=[];
  for (const [name,params,type,...values] of props) {
    if (name==='rrule') {
      const rule=values[0];
      check(type==='recur' && values.length===1 && rule && !result.some(p=>p[0]===name));
      check(['SECONDLY','MINUTELY','HOURLY','DAILY','WEEKLY','MONTHLY','YEARLY'].includes(rule.freq));
      check(!(rule.until && rule.count));
      for (const [k,v] of Object.entries(rule)) {
        check(/^(freq|count|until|interval|wkst|by(second|minute|hour|day|monthday|yearday|weekno|month|setpos))$/.test(k));
        check(/^[A-Za-z0-9,:+-]{1,4096}$/.test(String(v)));
        if (k==='count' || k==='interval') check(Number.isSafeInteger(v) && v>0);
      }
      result.push([name,{},type,rule]);
    }
    if (['exdate','rdate','recurrence-id'].includes(name)) {
      check(values.length>0 && values.length<=500);
      if (name==='recurrence-id') check(values.length===1 && !result.some(p=>p[0]===name));
      const out={};
      for (const v of values) {
        const date=dateValue([name,params,type,v],fallback);
        check(date.allDay===start.allDay);
        if (!date.allDay && !v.endsWith('Z')) out.tzid=date.timezone;
      }
      if (params.range) {
        check(name==='recurrence-id' && params.range==='THISANDFUTURE');
        out.range=params.range;
      }
      result.push([name,out,type,...values]);
    }
    if (name==='status' && ['CANCELLED','TENTATIVE','CONFIRMED'].includes(values[0]))
      result.push([name,{},'text',values[0]]);
  }
  return result;
}

function decode([,props],fallback,published) {
  const single = key => {
    const matches=props.filter(p=>p[0]===key);
    check(matches.length<=1 && (!matches.length || matches[0].length===4));
    return matches[0];
  };
  const value = key => single(key)?.[3];
  if (published && value('status')!=null) {
    const status=String(value('status')).toUpperCase();
    check(['TENTATIVE','CANCELLED','CONFIRMED'].includes(status));
    single('status')[3]=status;
  }
  const uid=clean(value('uid'),1024);
  check(uid.trim() && !uid.includes('\n'));
  const title=clean(value('summary') ?? '',2048);
  const description=clean(value('description') ?? '',65536);
  // A cancelled detached occurrence may carry just the original instance date.
  const start=dateValue(single('dtstart') ?? (value('status')==='CANCELLED' && single('recurrence-id')),fallback);
  const finish=single('dtend'), duration=value('duration');
  check(!(finish && duration));
  let endAt;
  if (finish) {
    const end=dateValue(finish,fallback);
    check(start.allDay===end.allDay && end.value>start.value);
    endAt=end.value;
  } else if (duration) endAt=durationEnd(duration,start);
  else endAt=start.allDay ? advance(start.value,1) : start.value;
  const extra=recurrence(props,start,fallback);
  const instance=extra.find(p=>p[0]==='recurrence-id');
  const occurrence=instance ? dateValue(instance,fallback).value : null;
  const timezone=value('x-academic-timezone') ? zone(value('x-academic-timezone')) : start.timezone;
  const fields={title:title.trim()?title:'—',description,type:'event',allDay:start.allDay,timezone,
    startAt:start.value,endAt,completed:false};
  const ical={uid,occurrence,extra,allDay:start.allDay,importedAt:Date.now()};
  normalize({...fields,ical,id:uid,kind:'event',provider:'ical'});
  if (published) {
    const sequence=value('sequence') ?? 0;
    check(Number.isSafeInteger(sequence) && sequence>=0);
    const revision=single('last-modified');
    const stamp=revision ?? single('dtstamp');
    const modified=stamp?dateValue(stamp,'UTC').value:null;
    return {fields,ical,sequence,modified,lastModified:revision && Number.isInteger(modified)?modified:null};
  }
  return {fields,ical};
}

export const parseCalendar=(source,timezone='UTC')=>readCalendar(source,timezone,false);
// Only used with bounded server downloads. Personal file limits remain unchanged.
export const parsePublishedCalendar=(source,timezone,expectedName)=>readCalendar(source,timezone,true,expectedName);
function readCalendar(source,timezone,published,expectedName) {
  return checked(()=>{
    check(typeof source==='string' && Buffer.byteLength(source)<=(published ? 2*1024*1024 : maxBytes));
    const raw=source.replace(/^\uFEFF/,'').replace(/\r?\n[ \t]/g,'').trim();
    const lines=raw.split(/\r?\n/);
    check(lines.length<=(published ? 40000 : 12000) && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]|\r(?!\n)/.test(raw));
    const stack=[];
    let dates=0;
    for (const line of lines) {
      check(line.length<=65536 && !/(^|[;:])(?:__proto__|constructor|prototype)(?:[;:=]|$)/i.test(line));
      if (/^BEGIN:/i.test(line)) {
        check(stack.length<4);
        stack.push(line.slice(6).toLowerCase());
      } else if (/^END:/i.test(line)) check(stack.pop()===line.slice(4).toLowerCase());
      if (/^(?:RDATE|EXDATE)[:;]/i.test(line)) {
        dates+=line.split(',').length;
        check(dates<=2000);
      }
      if (/^RRULE[:;]/i.test(line)) check(/^RRULE:[A-Z0-9=,;+-]{1,4096}$/i.test(line));
    }
    check(!stack.length);
    const [name,props,children]=ICAL.parse(raw);
    check(name==='vcalendar' && props.some(p=>p[0]==='version' && p[3]==='2.0'));
    const events=children.filter(c=>c[0]==='vevent');
    check((events.length || (published && expectedName)) && events.length<=(published ? 1500 : maxEvents));
    if (published) {
      if (expectedName) check(props.find(p=>p[0]==='x-wr-calname')?.[3]===expectedName);
      // An invitation, a cancellation message or a truncated document isn't a snapshot.
      check(props.every(p=>p[0]!=='method' || p[3]==='PUBLISH'));
      check(!children.some(c=>!['vevent','vtimezone'].includes(c[0])));
    }
    const calendarZone=props.find(p=>p[0]==='x-wr-timezone')?.[3];
    const fallback=zone(calendarZone ?? timezone);
    return events.map(c=>decode(c,fallback,published));
  });
}

const nativeUid=(owner,id)=>createHash('sha256').update(JSON.stringify([owner,id])).digest('hex')+'@academic.invalid';
const identity=({uid,occurrence})=>JSON.stringify([uid,occurrence??null]);
const textProp=(key,value)=>[key,{},'text',value];
const utc=value=>new Date(value).toISOString().slice(0,19)+'Z';
export function exportCalendar(owner,items,events,mask=false,language='en') {
  return checked(()=>{
    check(Array.isArray(events) && events.length>0 && events.length<=maxEvents);
    const snapshots=new Map(items.filter(i=>i.kind==='event' && i.fields.ical).map(i=>[i.id,i.fields.ical]));
    const stamp=utc(Date.now());
    const seen=new Set();
    const components=events.map(input=>{
      const ical=snapshots.get(input.id);
      const kind=input.kind==='deadline'?'deadline':'event';
      const e=normalize({...input,ical,kind,provider:ical?'ical':'personal',timezone:zone(input.timezone)});
      check(!seen.has(e.id));
      seen.add(e.id);
      const uid=ical ? (mask ? nativeUid(owner,'series:'+ical.uid) : ical.uid) : nativeUid(owner,e.id);
      const props=[textProp('uid',uid),['dtstamp',{},'date-time',stamp],
        textProp('summary',mask ? (language==='zh'?'忙碌':'Busy') : clean(e.title,2048)),textProp('x-academic-timezone',e.timezone)];
      if (!mask && kind==='deadline') props.push(textProp('categories',input.official?'Official deadline':'Personal deadline'));
      if (!mask && e.description) props.push(textProp('description',clean(e.description,65536)));
      const local=ical?.extra.some(p=>p[0]==='rrule'||p[0]==='rdate') && e.timezone!=='UTC';
      function add(key,v) {
        if (e.allDay) props.push([key,{},'date',v]);
        else if (local) props.push([key,{tzid:e.timezone},'date-time',wall(v,e.timezone)]);
        else props.push([key,{},'date-time',utc(v)]);
      }
      add('dtstart',e.startAt);
      if (e.endAt!=null && e.endAt!==e.startAt) add('dtend',e.endAt);
      if (ical) props.push(...ical.extra);
      return ['vevent',props,[]];
    });
    const output=ICAL.stringify(['vcalendar',[textProp('version','2.0'),textProp('prodid','-//Academic Workspace//Calendar//EN')],components]);
    check(Buffer.byteLength(output)<=maxBytes);
    return output;
  });
}

// Preview and commit always parse the same untrusted bytes on the server.
// Only a server-created metadata object can pass into workspace storage.
export function calendarRequest(db,owner,body) {
  const {items,version}=db.read(owner);
  if (body.action==='export') {
    if (body.version!==version) throw new WorkspaceError(409,'stale');
    check(body.mask===undefined || typeof body.mask==='boolean');
    return {ics:exportCalendar(owner,items,body.events,body.mask===true,body.language)};
  }
  check(['preview','import'].includes(body.action));
  const events=parseCalendar(body.source,body.timezone);
  const seen=new Set(items.filter(i=>i.kind==='event').map(i=>identity(i.fields.ical || {uid:nativeUid(owner,i.id)})));
  // Derived deadlines have no workspace row. The browser can supply visible
  // keys solely to suppress duplicates. These never grant access to a record.
  if (body.deadlines!=null) {
    check(Array.isArray(body.deadlines));
    for (const id of body.deadlines) {
      check(typeof id==='string' && id.startsWith('["deadline",'));
      seen.add(identity({uid:nativeUid(owner,id)}));
    }
  }
  const preview=events.map(({fields,ical})=>{
    const key=identity(ical);
    const duplicate=seen.has(key);
    seen.add(key);
    return {...fields,duplicate,recurring:ical.extra.some(p=>p[0]!=='status'),
      cancelled:ical.extra.some(p=>p[0]==='status' && p[3]==='CANCELLED')};
  });
  if (body.action==='preview') return {events:preview,version};
  const {selected}=body;
  check(Array.isArray(selected) && selected.length && selected.every(i=>Number.isInteger(i) && i>=0 && i<events.length));
  const chosen=new Set(selected);
  return db.importEvents(owner,events.filter((_,i)=>chosen.has(i) && !preview[i].duplicate),body.version);
}
