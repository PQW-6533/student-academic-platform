import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCalendar, exportCalendar } from '../lib/ical.js';

const calendar = body=>'BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nUID:test@example.org\nSUMMARY:Test\n'+body+'\nEND:VEVENT\nEND:VCALENDAR';
test('round trip keeps recurring wall time, exceptions and opaque text without active content',()=>{
  const source=calendar([
    'DTSTART;TZID=America/New_York:20260301T090000',
    'DTEND;TZID=America/New_York:20260301T101500',
    'RRULE:FREQ=WEEKLY;COUNT=5;BYDAY=SU',
    'EXDATE;TZID=America/New_York:20260308T090000',
    'RDATE;TZID=America/New_York:20260412T090000',
    'DESCRIPTION:<img src=x>\\nLine\\, two\\; foo',
    'URL:javascript:evil','ATTACH:https://invalid.example',
    'BEGIN:VALARM','ACTION:DISPLAY','END:VALARM',
  ].join('\r\n'));
  const [{fields,ical}]=parseCalendar(source);
  assert.equal(fields.startAt,Date.parse('2026-03-01T14:00Z'));
  assert.equal(fields.endAt,Date.parse('2026-03-01T15:15Z'));
  assert.equal(fields.description,'<img src=x>\nLine, two; foo');
  const out=exportCalendar('a',[{id:'i',kind:'event',fields:{ical}}],[{...fields,id:'i'}]);
  assert.doesNotMatch(out,/VALARM|ATTACH|javascript|URL:/);
  const [again]=parseCalendar(out);
  assert.deepEqual(again.fields,fields);
  assert.deepEqual(again.ical.extra,ical.extra);
  assert.equal(again.ical.uid,ical.uid);
});
test('Outlook Windows zone, floating time, DST and exclusive all-day duration',()=>{
  const event=(body,tz)=>parseCalendar(calendar(body),tz)[0].fields;
  assert.equal(event('DTSTART;TZID="Eastern Standard Time":20260309T090000').startAt,Date.parse('2026-03-09T13:00Z'));
  assert.equal(event('DTSTART:20260309T090000','Asia/Shanghai').startAt,Date.parse('2026-03-09T01:00Z'));
  assert.equal(event('DTSTART;VALUE=DATE:20260308\nDURATION:P2D').endAt,'2026-03-10');
  const span=event('DTSTART;TZID=America/Detroit:20260307T090000\nDURATION:P1D');
  assert.equal(span.endAt-span.startAt,23*3600000);
});
test('deadline exports have no artificial duration, preserve escaped UTF-8 and stable owner-scoped IDs',()=>{
  const events=['2026-11-01',Date.parse('2026-11-01T06:30Z')].map((startAt,i)=>({
    id:'private-id'+i,kind:'deadline',timezone:'America/Detroit',allDay:!i,startAt,title:'中文'.repeat(45)+'\nATTACH:bad',
  }));
  const out=owner=>exportCalendar(owner,[],events);
  const a=out('a');
  assert.doesNotMatch(a,/DTEND|private-id|\r\nATTACH:/);
  assert.match(a,/DTSTART;VALUE=DATE:20261101/);
  const read=o=>parseCalendar(o).map(x=>x.ical.uid);
  assert.deepEqual(read(a),read(out('a')));
  assert.notDeepEqual(read(a),read(out('b')));
  assert.deepEqual(parseCalendar(a).map(x=>x.fields.startAt),events.map(e=>e.startAt));
  assert.equal(parseCalendar(a)[0].fields.title,events[0].title);
});
test('malformed, over-limit, ambiguous and invalid calendar data fails closed',()=>{
  for(const source of ['no file','x'.repeat(524289),calendar('DTSTART:20260230T120000Z'),
    calendar('DTSTART;TZID=Unknown/Place:20260403T120000'),
    calendar('DTSTART;TZID=America/Detroit:20260308T023000'),
    calendar('DTSTART:20260601T120000Z\nDTEND:20260601T110000Z'),
    calendar('DTSTART:20260601T120000Z\nRRULE:FREQ=DAILY;COUNT=-1'),
    calendar('DTSTART:20260601T120000Z\nUID:another'),calendar('BEGIN:VEVENT')])
    assert.throws(()=>parseCalendar(source),{message:'calendar'});
});

test('calendar timezone, first fall-back occurrence and cancellation without DTSTART',()=>{
  const source=calendar('DTSTART:20261101T013000').replace('VERSION:2.0','VERSION:2.0\nX-WR-TIMEZONE:America/Detroit');
  assert.equal(parseCalendar(source)[0].fields.startAt,Date.parse('2026-11-01T05:30:00Z'));
  const cancel=calendar('RECURRENCE-ID:20260601T130000Z\nSTATUS:CANCELLED');
  const [record]=parseCalendar(cancel);
  assert.equal(record.ical.occurrence,Date.parse('2026-06-01T13:00Z'));
  assert.ok(record.ical.extra.some(p=>p[0]==='status' && p[3]==='CANCELLED'));
});
