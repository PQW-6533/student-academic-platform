import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { sources, publicCalendars, publicEvents, classify, schoolDay } from '../lib/public-calendar.js';

const calendar=(...rows)=>['BEGIN:VCALENDAR','VERSION:2.0','METHOD:PUBLISH','X-WR-CALNAME:'+sources[0].name,...rows,'END:VCALENDAR'].join('\r\n');
const response=(text,headers={})=>new Response(text,{headers:{'Content-Type':'text/calendar; charset=utf-8',...headers}});
const event=(id,title,start='20261220',extra=[])=>[
  'BEGIN:VEVENT','UID:'+id,'SUMMARY:'+title,'DTSTART;VALUE=DATE:'+start,...extra,'END:VEVENT'
].join('\r\n');
const sixHours=21600000;
function fixture(t) {
  const db=new DatabaseSync(':memory:');
  db.exec('CREATE TABLE records(collection TEXT,id TEXT,value TEXT,PRIMARY KEY(collection,id))');
  t.after(()=>db.close());
  let time=Date.UTC(2026,11,1);
  const calls=[];
  const feeds=new Map(sources.map(s=>[s.url,()=>response(calendar(event('a','Winter Break')).replace(sources[0].name,s.name),{ETag:'"v1"'})]));
  const options={database:()=>db,now:()=>time,request:async(url,opts)=>{
    assert.equal(opts.credentials,'omit');
    assert.equal(opts.redirect,'error');
    assert.ok(opts.signal);
    assert.ok(!opts.headers.Authorization && !opts.headers.Cookie);
    calls.push([url,opts]);
    return feeds.get(url)();
  }};
  return {options,calls,feeds,advance:n=>time+=n,service:publicCalendars(options)};
}

test('a single shared refresh per source, six-hour cache, conditional checks and restart',async t=>{
  const {service,options,calls,feeds,advance}=fixture(t);
  assert.equal(service.snapshot().complete,false);
  await Promise.all([service.refresh(),service.refresh()]);
  assert.equal(calls.length,sources.length);
  assert.equal(service.snapshot().complete,true);
  const afterRestart=publicCalendars(options);
  advance(sixHours-1);
  await afterRestart.refresh();
  assert.equal(calls.length,sources.length);
  assert.equal(afterRestart.snapshot().feeds[0].events.length,1);
  const old=service.snapshot().feeds[0];
  advance(1);
  feeds.set(sources[0].url,()=>new Response(null,{status:304}));
  await afterRestart.refresh();
  assert.equal(calls.length,sources.length*2);
  assert.equal(calls[sources.length][1].headers['If-None-Match'],'"v1"');
  const latest=service.snapshot().feeds[0];
  assert.ok(latest.syncedAt>old.syncedAt);
  assert.equal(old.changedAt,latest.changedAt);
  assert.equal(latest.events[0].id,old.events[0].id);
});
test('full refresh deduplicates by UID and instance, handles edits, cancellations and deletions',async t=>{
  const {service,feeds,advance}=fixture(t);
  const url=sources[0].url;
  feeds.set(url,()=>response(calendar(event('a','Latest','20261220',['SEQUENCE:2']),event('a','Older'),
    event('a','Moved','20261225',['RECURRENCE-ID;VALUE=DATE:20261222']),event('b','Other'))));
  await service.refresh();
  const first=service.snapshot().feeds[0].events;
  assert.equal(first.length,3);
  assert.deepEqual(service.snapshot().feeds[0].range,{first:'2026-12-20',last:'2026-12-25'});
  assert.equal(first[0].title,'Latest');
  assert.equal(first[0].capabilities.edit,false);
  assert.equal(first[0].capabilities.writeExternal,false);
  feeds.set(url,()=>response(calendar(event('a','Updated'),event('b','Cancelled','20261220',['STATUS:CANCELLED']))));
  advance(sixHours);
  await service.refresh();
  const updated=service.snapshot().feeds[0].events;
  assert.equal(updated.length,1);
  assert.equal(updated[0].id,first[0].id);
  assert.equal(updated[0].title,'Updated');
});
test('failed or incomplete downloads retain cached rows and revoke school-day certainty',async t=>{
  const {service,feeds,advance}=fixture(t);
  const url=sources[0].url;
  feeds.set(url,()=>response(calendar(event('a','No School'))));
  await service.refresh();
  const first=service.snapshot().feeds[0];
  assert.equal(service.day('2026-12-20').status,'closed');
  for(const failure of [()=>new Response('blocked',{status:403}),()=>new Response('<html>Challenge</html>'),
    ()=>new Response('a'.repeat(2097153)),()=>response(calendar()),()=>response(calendar(event('a','Changed')).slice(0,-10)),
    ()=>{throw Error('offline');}]) {
    feeds.set(url,failure);
    advance(sixHours);
    await service.refresh();
    const {feeds:[failed,other],complete}=service.snapshot();
    assert.equal(complete,false);
    assert.equal(other.stale,false);
    assert.equal(failed.stale,true);
    assert.deepEqual(failed.events,first.events);
    assert.equal(failed.syncedAt,first.syncedAt);
    assert.equal(service.day('2026-12-20').status,'unknown');
  }
});

test('district wording is interpreted conservatively for high school students',()=>{
  for(const title of ['NO SCHOOL / WINTER BREAK','NO SCHOOL / MID-WINTER BREAK','Thanksgiving Break - NO SCHOOL',
    'NO SCHOOL - SPRING BREAK','NO SCHOOL PK-21, Good Friday','MLK Day of Service; NO SCHOOL',
    'NO SCHOOL (Staff PD)','NO SCHOOL, Staff PD, Diwali, End of Quarter 1','NO SCHOOL - Memorial Day'])
    assert.equal(classify(title).effect,'closed',title);
  for(const title of ['1/2 DAY - PK-12 (9-12 Exams)','Conferences (1/2 DAY PK-12)',
    'First Day of School, Half Day PK-12, Staff PD','Half Day PK-12, Conferences'])
    assert.equal(classify(title).effect,'half',title);
  for(const title of ['Possibility of snow','Possible snow day','Snow Day Make-up','Forecast: School Closed',
    'Preschool & Kdg Half Day ONLY','No School for Elementary','Thanksgiving Day','Winter Break Ends','No School?'])
    assert.equal(classify(title).effect,null,title);
  assert.equal(classify('End of Semester 1 / Quarter 2').category,'grading');
  assert.equal(classify('NO SCHOOL / WINTER BREAK').category,'break');
  assert.equal(classify('Thanksgiving Day').category,'holiday');
});
test('Detroit days use explicit dates and exclusive ends. Timed or tentative events cannot establish a closure',()=>{
  const {events}=publicEvents(sources[0],calendar(
    event('a','No School','20260307',['DTEND;VALUE=DATE:20260309']),
    event('b','No School','20260309',['STATUS:TENTATIVE']),
    event('c','No School').replace('VALUE=DATE:20261220','TZID=America/New_York:20260309T090000'),
    event('d','Half Day','20260307'),event('g','End of Quarter 3','20260310')
  ),1);
  const day=date=>schoolDay({complete:true,feeds:[{id:sources[0].id,events,syncedAt:1}]},date);
  assert.equal(day('2026-03-07').conflict,true);
  assert.equal(day('2026-03-07').status,'unknown');
  assert.equal(day('2026-03-08').timezone,'America/Detroit');
  assert.equal(day('2026-03-08').status,'closed');
  assert.equal(day('2026-03-09').status,'unknown');
  assert.equal(day('2026-03-10').status,'unknown');
  assert.ok(day('2026-03-10').markers[0].grading);
  assert.equal(day('2026-03-10').emergencyFeedVerified,false);
});

test('four verified source identities, an empty THS calendar, and no duplicated board meetings',()=>{
  const feeds=sources.map(source=>{
    const rows=source.id==='troy-high'?[]:source.id==='troy-activities'?[event('c','Concert')]:[event('b','TSD Board Workshop')];
    const parsed=publicEvents(source,calendar(...rows).replace(sources[0].name,source.name),1234);
    return {...source,...parsed,syncedAt:1234};
  });
  const active=feeds.filter(f=>f.enabled).map(f=>f.id);
  assert.deepEqual(active,['troy-district','troy-high','troy-activities']);
  assert.equal(feeds.find(f=>f.id==='troy-high').partial,false);
  const entries=globalThis.Academic.publicEntries;
  assert.deepEqual(entries(feeds,active).map(e=>e.title),['Concert']);
  assert.equal(entries(feeds,['troy-board']).length,1);
  const selected=[...active,'troy-board'];
  const combined=entries(feeds,selected);
  assert.equal(combined.length,2);
  assert.deepEqual(combined[0].publicSources,['troy-district','troy-board']);
  assert.equal(entries(feeds,selected,'troy-activities')[0].title,'Concert');
  assert.throws(()=>publicEvents(sources[1],calendar(event('bad','Wrong source')),1),/calendar/);
});

test('a published closure never moves a matching official or personal deadline',()=>{
  const model={courses:[],events:[],assignments:[{provider:'schoology',key:'work',title:'Quiz',conflict:true,
    original:{dueAt:'2026-12-20'},dueAt:'2026-12-21',manual:false}]};
  const {events}=publicEvents(sources[0],calendar(event('work','NO SCHOOL')),1);
  const merged=globalThis.Academic.calendar(model,events);
  assert.equal(merged.length,3);
  assert.equal(merged.find(e=>e.official).startAt,'2026-12-20');
  assert.equal(merged.find(e=>e.kind==='deadline' && !e.official).startAt,'2026-12-21');
  assert.equal(model.assignments[0].original.dueAt,'2026-12-20');
});

test('valid empty, recurring, unchanged and expired sources have distinct states',async t=>{
  const {service,feeds,advance}=fixture(t);
  const high=sources.find(s=>s.id==='troy-high');
  feeds.set(high.url,()=>response(calendar().replace(sources[0].name,high.name)));
  const district=stamp=>response(calendar(event('a','No School','20261220',['RRULE:FREQ=WEEKLY;COUNT=2','DTSTAMP:'+stamp])));
  feeds.set(sources[0].url,()=>district('20261001T120000Z'));
  await service.refresh();
  const prior=service.snapshot().feeds[0];
  assert.ok(prior.partial && !prior.stale);
  assert.equal(service.day('2026-12-20').status,'unknown');
  const empty=service.snapshot().feeds.find(f=>f.id===high.id);
  assert.ok(!empty.partial && !empty.stale && empty.syncedAt && !empty.range);
  assert.equal(service.snapshot().complete,false);
  assert.equal(service.day('2026-12-20').complete,false);
  advance(sixHours);
  feeds.set(sources[0].url,()=>district('20261002T120000Z'));
  await service.refresh();
  assert.equal(service.snapshot().feeds[0].changedAt,prior.changedAt);
  assert.equal(service.day('2026-12-20').complete,false);
  advance(sixHours+600000);
  assert.ok(service.snapshot().feeds.every(f=>f.stale));
});

test('a valid empty calendar stays complete across restart and revalidation without implying attendance',async t=>{
  const {service,options,feeds,advance}=fixture(t);
  const high=sources.find(s=>s.id==='troy-high');
  feeds.set(high.url,()=>response(calendar().replace(sources[0].name,high.name),{ETag:'"empty"'}));
  await service.refresh();
  const empty=service.snapshot().feeds.find(f=>f.id===high.id);
  assert.equal(empty.stale,false);
  assert.equal(empty.partial,false);
  assert.deepEqual(empty.events,[]);
  assert.equal(service.snapshot().complete,true);
  assert.equal(service.day('2026-12-20').complete,true);
  assert.equal(service.day('2026-12-20').status,'unknown');

  // Simulate the old cache flag. A 304 has no body to reparse.
  options.database().prepare("UPDATE records SET value=json_set(value,'$.partial',json('true')) WHERE id=?").run(high.id);
  const restarted=publicCalendars(options);
  assert.equal(restarted.snapshot().complete,true);
  advance(sixHours);
  feeds.set(high.url,()=>new Response(null,{status:304}));
  await restarted.refresh();
  assert.equal(restarted.snapshot().complete,true);
  assert.ok(restarted.snapshot().feeds.find(f=>f.id===high.id).syncedAt>empty.syncedAt);

  advance(sixHours);
  feeds.set(high.url,()=>response(''));
  await restarted.refresh();
  assert.equal(restarted.snapshot().complete,false);
  assert.equal(restarted.snapshot().feeds.find(f=>f.id===high.id).stale,true);
  assert.equal(restarted.day('2026-12-20').complete,false);
  assert.equal(restarted.day('2026-12-20').status,'unknown');
});

test('school-day coverage excludes administrative outages and unexpanded activity recurrences',async t=>{
  const {service,feeds,advance}=fixture(t);
  const [district,board,high,activities]=sources;
  feeds.set(district.url,()=>response(calendar(event('d','No School'))));
  feeds.set(high.url,()=>response(calendar().replace(district.name,high.name)));
  feeds.set(board.url,()=>new Response(null,{status:503}));
  feeds.set(activities.url,()=>response(calendar(event('r','Concert','20261220',['RRULE:FREQ=WEEKLY;COUNT=2']))
    .replace(district.name,activities.name)));
  await service.refresh();
  const snapshot=service.snapshot();
  assert.equal(snapshot.complete,false);
  assert.equal(snapshot.feeds.find(f=>f.id===board.id).stale,true);
  assert.equal(snapshot.feeds.find(f=>f.id===activities.id).partial,true);
  assert.equal(service.day('2026-12-20').complete,true);
  assert.equal(service.day('2026-12-20').status,'closed');
  assert.equal(service.day('2026-12-21').status,'closed','published winter break');
  assert.equal(service.day('2026-12-19').status,'unknown');
  advance(sixHours);
  feeds.set(high.url,()=>response(calendar())); // Correct structure, wrong calendar name.
  await service.refresh();
  assert.equal(service.day('2026-12-20').complete,false);
  assert.equal(service.day('2026-12-20').status,'closed');
});

test('explicit cancellations can remove the last event without triggering the empty replacement guard',async t=>{
  const {service,feeds,advance}=fixture(t);
  const url=sources[0].url;
  feeds.set(url,()=>response(calendar(event('a','No School'))));
  await service.refresh();
  advance(sixHours);
  feeds.set(url,()=>response(calendar(event('a','No School','20261220',['STATUS:CANCELLED']))));
  await service.refresh();
  const {feeds:[district],complete}=service.snapshot();
  assert.equal(complete,true);
  assert.equal(district.stale,false);
  assert.deepEqual(district.events,[]);
  assert.equal(service.day('2026-12-20').status,'unknown');
});

test('feed gaps, stale data and cancellations cannot withdraw published dates',()=>{
  const date='2027-02-16';
  const {events,range}=publicEvents(sources[0],calendar(
    event('a','Meeting','20270201'),event('b','Concert','20270228'),
    event('c','Half Day','20270216'),event('c','Half Day','20270216',['STATUS:cancelled','SEQUENCE:2'])
  ),1);
  const feed={id:sources[0].id,syncedAt:1,events,range};
  const high={id:'troy-high',events:[],syncedAt:1};
  for (const flags of [{},{partial:true},{stale:true}]) {
    const result=schoolDay({feeds:[{...feed,...flags},high]},date);
    assert.equal(result.status,'closed');
    assert.equal(result.complete,!flags.partial && !flags.stale);
    assert.equal(result.stale,!!flags.stale);
    assert.equal(result.evidence.length,1);
    assert.equal(result.inPublishedTerm,true);
  }
  const outside=schoolDay({feeds:[feed,high]},'2030-06-07');
  assert.equal(outside.inPublishedTerm,false);
  assert.equal(outside.status,'unknown');
  assert.equal(outside.complete,true,'feed health does not imply attendance');
});

test('only explicit, confirmed, newer district revisions supersede print and never silence other notices',()=>{
  const date='2027-02-16';
  const props=['STATUS:CONFIRMED','SEQUENCE:2','LAST-MODIFIED:20260901T120000Z'];
  const district=(extra=props,title='Revised schedule: Half day')=>({
    id:sources[0].id,syncedAt:2,...publicEvents(sources[0],calendar(event('r',title,'20270216',extra)),2)
  });
  const day=(...feeds)=>schoolDay({feeds},date);
  const revised=day(district());
  assert.equal(revised.status,'half');
  assert.equal(revised.published,'closed');
  assert.equal(revised.revised,true);
  assert.equal(revised.evidence[1].revision,'2026-09-01');
  assert.equal(day(district(props,'Half Day')).conflict,true);
  assert.equal(day(district([...props.slice(0,2),'DTSTAMP:20260901T120000Z'])).status,'closed');
  assert.equal(day(district([...props.slice(0,2),'LAST-MODIFIED:20260630T010000Z'])).conflict,true,'same Detroit revision date');
  assert.equal(day({...district(),partial:true}).status,'unknown');
  assert.equal(day({...district(),stale:true}).status,'closed');
  const other={id:'troy-high',syncedAt:2,...publicEvents(sources[0],calendar(event('h','No school','20270216')),2)};
  const conflict=day(district(),other);
  assert.equal(conflict.conflict,true);
  assert.equal(conflict.status,'unknown');
  assert.equal(day({...other,id:'troy-board'}).evidence.length,1);
});

test('Detroit autumn transition and school labels leave both deadline instants untouched',()=>{
  const {Academic}=globalThis;
  const date='2026-11-01';
  const feed={id:sources[0].id,syncedAt:1,...publicEvents(sources[0],calendar(event('x','No school','20261101')),1)};
  const official=Date.parse('2026-11-01T01:30:00-05:00');
  const personal=Date.parse('2026-11-01T01:30:00-04:00');
  const model={events:[],courses:[],assignments:[{key:'x',provider:'schoology',dueAt:personal,conflict:true,original:{dueAt:official}}]};
  assert.equal(schoolDay({feeds:[feed]},date).status,'closed');
  assert.equal(schoolDay({feeds:[feed]},'2026-11-02').status,'unknown');
  const deadlines=Academic.calendar(model,feed.events).filter(e=>e.kind==='deadline');
  assert.deepEqual(deadlines.map(e=>[e.official,e.startAt,Academic.span(e,Academic.schoolZone).first]),
    [[false,personal,date],[true,official,date]]);
});
