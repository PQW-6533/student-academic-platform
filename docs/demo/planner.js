import {date,time,now,event,notify} from './scenario.js';
export const overlaps=(a,b,gap=0)=>a.startAt<b.endAt+gap && b.startAt<a.endAt+gap;
export function busy(e) {
  return e.allDay?{startAt:time(e.startAt,0),endAt:time(e.endAt,0)}:e;
}
export function conflicts(s) {
  return [...s.events,...s.sessions.filter(e=>!e.completed)].filter((e,i,list)=>
    busy(e).endAt>now(s) && list.some((f,j)=>j!==i && overlaps(busy(e),busy(f))));
}
export function queue(s) {
  return s.tasks.filter(a=>!a.done && a.status!=='Excused').sort((a,b)=>
    rank(a)-rank(b));
}
function rank(a) {
  return a.dueAt-3600000*(3*a.priority+a.difficulty)-a.minutes*60000;
}
export function remaining(s,a) {
  return Math.max(0,a.minutes-s.sessions.filter(e=>e.task===a.id && e.completed)
    .reduce((sum,e)=>sum+(e.endAt-e.startAt)/60000,0));
}
function validPrefs(p) {
  return [p.start,p.end,p.rest].every(Number.isInteger) && p.start>=0 && p.start<p.end &&
    p.end<=1380 && p.rest>=0 && p.rest<=60 && p.days.length>0;
}
export function eligible(s,slot,others,p) {
  const day=Academic.day(slot.startAt), index=Array.from({length:7},(_,i)=>date(i)).indexOf(day);
  if (!validPrefs(p) || index<0 || !p.days.includes(index) || slot.startAt<now(s) ||
      slot.startAt<time(day,p.start) || slot.endAt>time(day,p.end) || slot.endAt<=slot.startAt) return false;
  const task=s.tasks.find(a=>a.id===slot.task);
  if (!task || task.done || task.status==='Excused' || (task.dueAt>now(s) && slot.endAt>task.dueAt)) return false;
  const school=SchoolDays.resolve(day);
  // Explicit availability is still required on weekends and published days off.
  const floor=index>=5 || school.status==='closed'?0:school.status==='half'?780:960;
  return slot.startAt>=time(day,floor) && !s.events.some(e=>overlaps(slot,busy(e))) &&
    !others.some(e=>overlaps(slot,e,p.rest*60000));
}
export function generate(s,p) {
  if(!validPrefs(p)) throw Error('availability');
  const slots=[],unscheduled=[];
  const done=s.sessions.filter(e=>e.completed);
  for(const a of queue(s)) {
    let left=remaining(s,a);
    for(let i=0;i<7 && left;i++) {
      if(!p.days.includes(i) || date(i)<s.today) continue;
      for(let m=p.start;m<p.end && left;m+=5) {
        const duration=Math.min(left,a.difficulty===3?35:45,p.end-m);
        if(duration<Math.min(left,10)) break;
        const slot={...event('personal',a.title,date(i),m,duration),task:a.id};
        if(!eligible(s,slot,[...done,...slots],p)) continue;
        slots.push(slot);
        left-=duration;
        m+=duration-5;
      }
    }
    if(left) unscheduled.push({id:a.id,minutes:left});
  }
  s.prefs=p;
  s.draft={slots:slots.sort((a,b)=>a.startAt-b.startAt),unscheduled};
}
export function accept(s) {
  if(!s.draft?.slots.length) throw Error('empty');
  const next=s.sessions.filter(e=>e.completed);
  for(const slot of s.draft.slots) {
    if(!eligible(s,slot,next,s.prefs)) throw Error('conflict');
    next.push({...slot,id:'study-'+s.serial++});
  }
  s.sessions=next;
  s.draft=null;
  notify(s,'accepted',null);
}
export function move(s,id,day,start,length) {
  const old=s.sessions.find(e=>e.id===id && !e.completed);
  if(!old || !Number.isInteger(start) || !Number.isInteger(length) || length<1 || length>180 ||
      start<0 || start+length>=1440 || !Academic.validDay(day)) throw Error('range');
  const next={...old,startAt:time(day,start),endAt:time(day,start+length)};
  if(!eligible(s,next,s.sessions.filter(e=>e!==old),s.prefs)) throw Error('conflict');
  Object.assign(old,next);
  s.draft=null;
  notify(s,'moved',old.task);
}
export function finish(s,id) {
  const slot=s.sessions.find(e=>e.id===id && !e.completed);
  if(!slot) throw Error('missing');
  slot.completed=true;
  const a=s.tasks.find(a=>a.id===slot.task);
  if(!remaining(s,a)) a.done=true;
  s.draft=null;
  notify(s,'studied',a.id);
}
