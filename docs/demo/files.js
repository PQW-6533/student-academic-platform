// Local, bounded snapshots only. Never load remote URLs or embedded attachments.
import ICAL from './ical.min.js';
import {now} from './scenario.js';
function value(prop) {
  const v=prop.getFirstValue().toString();
  if(prop.type==='date' && Academic.validDay(v)) return v;
  if(prop.type!=='date-time') throw Error('date');
  return Academic.fromWall(v.replace(/Z$/,''),v.endsWith('Z')?'UTC':prop.getParameter('tzid') || Academic.schoolZone);
}
export function read(source) {
  if(source.length>131072 || !/^BEGIN:VCALENDAR\r?\n/i.test(source) ||
    !/END:VCALENDAR\s*$/i.test(source) || (source.match(/^BEGIN:/gmi)||[]).length>300) throw Error('file');
  const root=new ICAL.Component(ICAL.parse(source));
  const rows=root.getAllSubcomponents('vevent');
  if(!rows.length || rows.length>100 || root.getFirstPropertyValue('method')==='CANCEL') throw Error('file');
  return rows.map(row=>{
    const uid=row.getFirstPropertyValue('uid'),title=row.getFirstPropertyValue('summary');
    if(typeof uid!=='string' || !uid || uid.length>512 || typeof title!=='string' || title.length>300 ||
       ['rrule','rdate','recurrence-id'].some(k=>row.hasProperty(k)) ||
       String(row.getFirstPropertyValue('status')).toUpperCase()==='CANCELLED') throw Error('event');
    const start=row.getFirstProperty('dtstart');
    return Academic.normalize({id:'file:'+uid,provider:'ical',kind:'event',title,
      startAt:value(start),endAt:value(row.getFirstProperty('dtend')),allDay:start.type==='date',
      timezone:start.getParameter('tzid') || Academic.schoolZone});
  });
}
export function write(s,events,privateMode=true) {
  const root=new ICAL.Component('vcalendar');
  root.addPropertyWithValue('version','2.0');
  root.addPropertyWithValue('prodid','-//Academic Demo//Calendar//EN');
  const instant=t=>ICAL.Time.fromJSDate(new Date(t),true);
  for(const e of events) {
    const row=new ICAL.Component('vevent');
    row.addPropertyWithValue('uid',e.exportId);
    row.addPropertyWithValue('summary',privateMode?'Busy':e.title);
    row.addPropertyWithValue('dtstamp',instant(now(s)));
    row.addPropertyWithValue('dtstart',e.allDay?ICAL.Time.fromDateString(e.startAt):instant(e.startAt));
    if(e.endAt!=null) row.addPropertyWithValue('dtend',e.allDay?ICAL.Time.fromDateString(e.endAt):instant(e.endAt));
    root.addSubcomponent(row);
  }
  return root.toString()+'\r\n';
}
