// Public data only. No OAuth, cookies, provider write capabilities or user-supplied URLs.
import { createHash } from 'node:crypto';
import { appDb } from './db.js';
import { parsePublishedCalendar } from './ical.js';

const Academic=globalThis.Academic;
const zone=Academic.schoolZone;
const hour=3600000;
const refreshInterval=6*hour;
const maxAge=refreshInterval+5*60000;
const collection='public-calendars-v1';
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

const district='https://www.troy.k12.mi.us';
const high='https://www.troycolts.org';
const subscription=(site,id)=>site+'/fs/calendar-manager/events.ics?calendar_ids='+id;
export const sources=[
  {id:'troy-district',page:district+'/resources/calendars-schedules',name:'TSD District-Wide Calendar',
    url:subscription(district,1),attendance:true,enabled:true,color:'#23579a'},
  {id:'troy-board',page:district+'/resources/calendars-schedules',name:'Board of Education Calendar',
    url:subscription(district,19),enabled:false,color:'#8653a8'},
  {id:'troy-high',page:high+'/resources/calendars-schedules',name:'THS Calendar',
    url:subscription(high,45),attendance:true,enabled:true,color:'#12664b'},
  {id:'troy-activities',page:high+'/resources/calendars-schedules',name:'Troy High Google Calendar - iCal',
    url:subscription(high,33),enabled:true,color:'#a14210'},
];

async function download(url,request,previous) {
  const headers={Accept:'text/calendar','User-Agent':'AcademicCalendar/1.0 (public calendar)'};
  if (previous?.etag) headers['If-None-Match']=previous.etag;
  if (previous?.lastModified) headers['If-Modified-Since']=previous.lastModified;
  const response=await request(url,{headers,credentials:'omit',redirect:'error',signal:AbortSignal.timeout(10000)});
  if (response.status===304 && previous?.syncedAt && (previous.etag || previous.lastModified)) return null;
  const limit=2*1024*1024;
  if (response.status!==200 || !response.body || Number(response.headers.get('content-length'))>limit) {
    await response.body?.cancel();
    throw Error('response');
  }
  if (!/^text\/calendar(?:;|$)/i.test(response.headers.get('content-type')||'')) {
    await response.body.cancel();
    throw Error('format');
  }
  const parts=[];
  let length=0;
  for await (const part of response.body) {
    length+=part.byteLength;
    if (length>limit) throw Error('size');
    parts.push(part);
  }
  return {text:new TextDecoder('utf8',{fatal:true}).decode(Buffer.concat(parts)),
    etag:response.headers.get('etag'),lastModified:response.headers.get('last-modified')};
}

// Attendance effects require explicit, unqualified wording. Holiday labels, weather
// forecasts, missing events and mere references to closures do not establish one.
export function classify(title) {
  const name=title.toLowerCase().replace(/[–—:,;()!]/g,' ').replace(/\s+[-/]\s+/g,' ').replace(/\s+/g,' ').trim();
  const none={category:'event',effect:null};
  if (/\b(?:possible|potential|if|tentative|cancelled|canceled|forecast|make[- ]?up|drill|may be|proposed|only)\b|\?/.test(name)) return none;
  const holiday=/\b(?:holiday|thanksgiving|memorial day|labor day|martin luther king|mlk day|good friday|diwali|independence day|christmas|new year.s day)\b/.test(name);
  const recess=/\b(?:winter|spring|summer|mid[- ]?winter|thanksgiving|holiday|labor day|fall) (?:break|recess|vacation)\b/.test(name);
  const grading=/\b(?:end|beginning|start|first day|last day) of (?:the )?(?:\d+(?:st|nd|rd|th) |first |second |third |fourth )?(?:quarter|semester|marking period|grading period|trimester)\b/.test(name);
  const category=recess?'break':holiday?'holiday':grading?'grading':'event';
  // Match whole district labels. A preschool, elementary or staff-only event
  // cannot describe attendance for a Troy High School student.
  const closed=/^(?:schools? closed|district closed|tsd closed|troy high school closed|all schools closed)$/;
  const noSchool=/^(?:no school|no classes)(?: (?:for )?(?:all students|all schools|grades k-12|k-12|pk-12|pk-21|grades 9-12|high school|hs|district wide))?(?: (?:staff pd|staff development|professional development|records day|teacher work day|winter break|mid-winter break|spring break|memorial day|labor day(?: break)?|thanksgiving(?: break)?|good friday|diwali|all saint's day|end of quarter [1-4]))*$/;
  const named=/^(?:winter break|spring break|thanksgiving(?: break)?|labor day|memorial day|mlk day of service|holiday) no school$/;
  if (closed.test(name) || noSchool.test(name) || named.test(name))
    return {category:category==='event'?'closure':category,effect:'closed',grading};
  const half=/^(?:(?:conferences|first day of school|high school|hs|grades 9-12) )?(?:half[- ]day|1\/2 day)(?: (?:for )?(?:all students|pk-12|k-12|grades 9-12|high school|hs))?(?: (?:9-12 exams|last day of school|staff pd|conferences))?$/;
  if (half.test(name)) return {category:'half',effect:'half'};
  return {category,effect:null};
}

export function publicEvents(source,text,at) {
  const byKey=new Map();
  const rows=parsePublishedCalendar(text,zone,source.name);
  for (const row of rows) {
    const {uid,occurrence}=row.ical;
    const key=JSON.stringify([uid,occurrence]);
    const old=byKey.get(key);
    if (old && (old.sequence>row.sequence || (old.sequence===row.sequence && old.modified>row.modified))) continue;
    byKey.set(key,row);
  }
  const changes=[];
  // A validated subscription can legitimately publish zero events.
  let partial=false;
  for (const {fields,ical,modified,sequence} of byKey.values()) {
    const status=ical.extra.find(p=>p[0]==='status')?.[3];
    if (status==='CANCELLED') continue;
    const recurrence=ical.extra.find(p=>p[0]==='rrule')?.[3] ?? null;
    const exceptions=ical.extra.filter(p=>['exdate','rdate','recurrence-id'].includes(p[0]));
    const series=!!recurrence || exceptions.some(p=>p[0]!=='recurrence-id');
    if (series) partial=true;
    const {category,effect,grading}=source.id==='troy-board'?{category:'event'}:classify(fields.title);
    const original={...fields,status:status||null,sequence};
    changes.push({...fields,original,category,grading:!!grading,recurrence,exceptions,modified,
      effect:source.attendance && fields.allDay && !series && status!=='TENTATIVE' ? effect??null:null,
      point:fields.startAt===fields.endAt,provider:source.id,account:source.id,externalId:ical.uid,
      occurrence:String(ical.occurrence??''),color:source.color,sync:{at,complete:!series}});
  }
  const events=Academic.applyChanges([],changes);
  const range=events.reduce((bounds,event)=>{
    const {first,last}=Academic.span(event,zone);
    return {first:!bounds || first<bounds.first?first:bounds.first,last:!bounds || last>bounds.last?last:bounds.last};
  },null);
  return {events,partial,range,empty:rows.length===0};
}

// The authenticated workspace is never read or written here. One atomic SQLite
// upsert publishes the complete snapshot and validators together for all visitors.
export function publicCalendars({database=appDb,request=globalThis.fetch,now=Date.now}={}) {
  const running=new Map();
  function read(id) {
    const row=database().prepare('SELECT value FROM records WHERE collection=? AND id=?').get(collection,id);
    return row?JSON.parse(row.value):{events:[],syncedAt:null,checkedAt:null};
  }
  function save(id,value) {
    database().prepare('INSERT INTO records(collection,id,value) VALUES (?,?,?) ON CONFLICT(collection,id) DO UPDATE SET value=excluded.value')
      .run(collection,id,JSON.stringify(value));
  }
  async function update(source) {
    const previous=read(source.id),at=now();
    if (previous.checkedAt!=null && at-previous.checkedAt<refreshInterval) return;
    try {
      const {url}=source;
      const key=digest(url);
      const response=await download(url,request,previous.key===key?previous:null);
      const current={...previous,syncedAt:at,checkedAt:at,failed:false};
      if (response) {
        const parsed=publicEvents(source,response.text,at);
        // An unexpected empty response can't silently erase a populated feed.
        if (parsed.empty && previous.events.length) throw Error('empty');
        // Finalsite can regenerate DTSTAMP with no change to calendar content.
        const hash=digest(parsed.events.map(({sync,modified,...e})=>e).sort((a,b)=>a.id.localeCompare(b.id)));
        Object.assign(current,parsed,{hash,changedAt:hash===previous.hash?previous.changedAt:at});
        Object.assign(current,{key,etag:response.etag,lastModified:response.lastModified});
      }
      save(source.id,current);
    } catch {
      save(source.id,{...previous,checkedAt:at,failed:true});
    }
  }
  function refresh() {
    return Promise.all(sources.map(source=>{
      if (!running.has(source.id)) running.set(source.id,update(source).finally(()=>running.delete(source.id)));
      return running.get(source.id);
    }));
  }
  function snapshot() {
    const feeds=sources.map(({id,page,name,enabled})=>{
      const row=read(id);
      const stale=row.syncedAt==null || now()-row.syncedAt>maxAge || !!row.failed;
      // Earlier snapshots marked empty calendars partial, even across HTTP 304s.
      const partial=row.events.length>0 && !!row.partial;
      return {id,page,name,enabled,stale,range:row.range??null,partial,syncedAt:row.syncedAt,checkedAt:row.checkedAt,
        changedAt:row.changedAt??null,events:row.events};
    });
    return {feeds,complete:feeds.every(f=>!f.stale && !f.partial)};
  }
  return {refresh,snapshot,day:date=>schoolDay(snapshot(),date)};
}

export function schoolDay({feeds},date) {
  if (!Academic.validDay(date)) throw Error('date');
  // Only district and school notices can establish attendance. The full calendar
  // still reports coverage for every source, including board and activity feeds.
  const complete=sources.filter(s=>s.attendance).every(source=>
    feeds.some(f=>f.id===source.id && f.syncedAt!=null && !f.stale && !f.partial));
  const evidence=[],markers=[];
  for (const feed of feeds) {
    if (feed.stale) continue;
    for (const e of feed.events) {
      if (!e.allDay || date<e.startAt || date>=e.endAt || e.original.status==='TENTATIVE' || !e.sync.complete) continue;
      const ref={provider:feed.id,event:e.id,syncedAt:feed.syncedAt};
      if (e.category!=='event') markers.push({...ref,category:e.category,grading:e.grading || e.category==='grading'});
      if (e.effect) evidence.push({...ref,effect:e.effect});
    }
  }
  const effects=new Set(evidence.map(e=>e.effect));
  return {date,timezone:zone,status:effects.size===1?evidence[0].effect:'unknown',
    conflict:effects.size>1,complete,evidence,markers,emergencyFeedVerified:false};
}

export const publicCalendar=publicCalendars();
export function startPublicCalendars() {
  const tick=()=>publicCalendar.refresh().catch(()=>console.error('Public calendar cache unavailable'));
  tick();
  const timer=setInterval(tick,60000);
  timer.unref();
  return timer;
}
