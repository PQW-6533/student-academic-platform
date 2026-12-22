import {sampleRows,shapeEvents} from '../outlook-model.js';

// Synthetic snapshots. The recording clock is a Detroit wall time, independent of the device.
export const base='2026-10-05';
export const date=n=>Academic.advance(base,n);
export const time=(day,minute)=>Academic.fromWall(day+'T'+clock(minute));
export const clock=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
export const stamp=t=>Academic.wall(t).slice(0,16).replace('T',' ');
export const now=s=>time(s.today,15*60+15);
export const text=(s,en,zh)=>s.zh?zh:en;
// Real Word documents published with the demo, opened in Word for the web (no sign-in) in a new tab.
const reportFile='demo/files/pendulum-lab-report.docx';
const viewer=path=>'https://view.officeapps.live.com/op/view.aspx?src='+encodeURIComponent('https://pqw-6533.github.io/student-academic-platform/'+path);
export const onlineDocs={'Pendulum lab report.docx':{url:viewer(reportFile),file:reportFile,
    summary:['Half done · data for 2 of 4 lengths, analysis started; error sources and conclusion still to write.',
      '完成一半 · 4 个长度中已测 2 个，分析已开始；误差来源和结论尚未完成。']}};
export const categories=['Assessments','Coursework'];
const catalog=[
  ['Honors Physics','Dr. Patel',79,92,'Motion graphs','Slope gives velocity. Compare the area under two velocity curves.'],
  ['Algebra II','Ms. Park',88,95,'Quadratic functions','Complete the square and identify the vertex.'],
  ['American Literature','Mr. Chen',90,94,'Close reading','Annotate two contrasting images and explain how the tone shifts.'],
  ['US History','Ms. Brooks',84,96,'Primary sources','Compare the audiences and purposes of two primary sources.'],
  ['Spanish III','Mr. Rivera',94,98,'Past tenses','Describe an interruption using both past tenses.'],
  ['Computer Science','Ms. Adams',92,97,'Algorithms','Trace a binary search and record the midpoint on each pass.']
];
function task(id,course,title,type,day,minutes,priority,difficulty,hour=21) {
  return {id,key:id,course,title,type,dueAt:time(date(day),hour*60),minutes,priority,difficulty,
    manual:course===null,provider:course===null?'personal':'schoology',done:false,documents:[]};
}
export function create() {
  const courses=catalog.map(([name,teacher,,,unit,guide],id)=>({id,name,teacher,unit,guide,
    weights:new Map([['Assessments',70],['Coursework',30]])}));
  const tasks=[
    task('lab',0,'Pendulum lab report','Lab',-3,30,3,2),
    task('essay',2,'The Great Gatsby • outline','Essay',0,55,3,2,21),
    task('quiz',1,'Quadratics quiz','Quiz',1,45,3,2,9),
    task('force',0,'Forces and Motion test','Test',2,95,3,3,10),
    task('spanish',4,'Mi fin de semana','Homework',2,25,1,1),
    task('source',3,'New Deal source analysis','Homework',3,40,2,2),
    task('app',5,'Build a route finder','Project',4,110,2,3),
    task('volunteer',null,'Prepare club sign-up sheets','Task',1,20,2,1),
    {...task('reading',2,'Chapter 4 reading','Reading',-3,0,1,1),status:'Excused'}
  ];
  tasks[0].status='Missing';
  // The overdue lab already has Michael's half-finished report linked.
  const report=onlineDocs['Pendulum lab report.docx'];
  tasks[0].documents.push({title:'Pendulum lab report.docx',url:report.url,file:report.file,summary:report.summary});
  for(const c of courses) {
    for(let n=0;n<6;n++) {
      const practice=n%2===1;
      const grade=catalog[c.id][practice?3:2]+[-3,-2,1,0,2,2][n];
      tasks.push({...task('past'+c.id+'-'+n,c.id,c.unit+' · '+(practice?'Practice ':'Check ')+(1+Math.floor(n/2)),
        practice?'Homework':'Quiz',[-21,-19,-14,-12,-7,-5][n],30,2,2),
        done:true,grade:practice?grade/2:grade,max:practice?50:100,category:categories[+practice]});
    }
  }
  // Reuse the same synthetic Graph rows and UTC conversion as MS_MOCK.
  const {events}=shapeEvents(sampleRows({start:base,end:date(14)}));
  events.push(event('outlook','Counselor follow-up',date(0),960,30),
    event('personal','Piano lesson',date(1),1080,60));
  for(let i=0;i<21;i+=7) for(const n of [0,2]) events.push(event('outlook','Soccer practice',date(n+i),1020,90));
  const s={today:base,zh:false,courses,tasks,events,sessions:[],draft:null,history:[],step:0,serial:1,
    prefs:{start:960,end:1260,rest:10,days:[0,1,2,3,4]}};
  for(const [id,kind] of [['lab','missing'],['essay','soon'],['force','assessment']]) notify(s,kind,id);
  return s;
}
export function event(provider,title,day,start,duration) {
  return Academic.normalize({id:JSON.stringify([provider,title,day,start]),kind:'event',provider,title,
    allDay:false,timezone:Academic.schoolZone,startAt:time(day,start),endAt:time(day,start+duration)});
}
export function period(s,id) {
  const weights=s.courses[id].weights;
  const items=s.tasks.filter(a=>a.course===id).map(a=>({...a,category:a.category || categories[+!['Test','Quiz'].includes(a.type)],
    max:a.max ?? (a.type==='Test'?100:50),grade:a.grade ?? null}));
  return {title:'Q1 · 2026',items,weights,grade:GradeLab.project(items,weights)};
}
export function notify(s,kind,id,detail='') {
  s.history.unshift({kind,id,detail,at:now(s),unread:true});
}
// Compare snapshots by provider ID rather than inferring a change from a missing row.
export function detectChanges(previous,current) {
  const old=new Map(previous.map(a=>[a.id,a]));
  const changes=[];
  for(const a of current) {
    const before=old.get(a.id);
    if(!before) { changes.push(['posted',a.id]); continue; }
    if(before.dueAt!==a.dueAt) changes.push(['deadline',a.id,stamp(before.dueAt)+' → '+stamp(a.dueAt)]);
    if(before.grade!==a.grade) changes.push(['grade',a.id,(before.grade ?? '—')+' → '+(a.grade ?? '—')]);
  }
  return changes;
}
export function scenarioChange(s) {
  if(s.step>=4) return;
  s.draft=null;
  const before=s.tasks.map(a=>({...a}));
  switch(s.step++) {
    case 0: {
      const a=s.tasks.find(x=>x.id==='app');
      a.dueAt=time(date(2),19*60);
      break;
    }
    case 1: {
      const a=task('vectors',0,'Vector warm-up','Homework',1,20,3,2);
      s.tasks.push(a);
      break;
    }
    case 2: {
      const a=s.tasks.find(x=>x.id==='past1-4');
      a.grade=94;
      break;
    }
    case 3: {
      const upcoming=s.sessions.filter(e=>!e.completed && e.startAt>=now(s));
      const slot=upcoming.find(e=>e.task==='volunteer') ?? upcoming[0];
      const start=slot?.startAt ?? time(s.today,1000);
      const meeting=Academic.normalize({id:'meeting',kind:'event',provider:'outlook',title:'Team meeting',
        allDay:false,timezone:Academic.schoolZone,startAt:start,endAt:slot?.endAt ?? start+45*60000});
      s.events.push(meeting);
      notify(s,'meeting',null,meeting.title+' · '+stamp(start));
      break;
    }
  }
  for(const change of detectChanges(before,s.tasks)) notify(s,...change);
}
