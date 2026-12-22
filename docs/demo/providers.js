import {date,now,period,stamp,text,notify,onlineDocs} from './scenario.js';
import {queue,remaining,conflicts} from './planner.js';

// Read models return values and route suggestions, never executable HTML or writes.
export const recordsProvider={
  read(s) {
    const attendance=[];
    for(let n=-21;n<0;n++) if(![0,6].includes(new Date(date(n)).getUTCDay()))
      attendance.push({day:date(n),status:n===-13?'absent':n===-6?'late':'present'});
    const grades=s.courses.map(c=>{
      const p=period(s,c.id);
      return {id:c.id,period:p.title,current:Math.round(p.grade),
        progress:GradeLab.project(p.items.filter(a=>a.dueAt<=now(s) && a.dueAt<=Date.parse(date(-7))),p.weights)};
    });
    return {attendance,grades};
  }
};
export const officeProvider={
  files:['Pendulum lab report.docx','Physics lab notebook.docx','Essay revision.docx','Project timeline.docx'],
  online:onlineDocs,
  link(s,id,file) {
    const a=s.tasks.find(a=>a.id===id);
    if(!a || (file!==-1 && !this.files.includes(this.files[file]))) throw Error('document');
    const title=file===-1?a.title+'.docx':this.files[file];
    if(!a.documents.some(d=>d.title===title)) {
      const online=file===-1?null:this.online[title];
      a.documents.push(online?{title,url:online.url,file:online.file,summary:online.summary}:{title,body:file===-1?'':'Outline • '+title.split('.')[0]});
      notify(s,'linked',id,title);
    }
  }
};
export const historyLabels={
  overdue:['Overdue','逾期'],missing:['Missing work','缺交作业'],soon:['Due soon','即将截止'],assessment:['Upcoming assessment','即将考试'],
  deadline:['Deadline changed','截止时间变更'],posted:['New assignment','新作业'],grade:['Score updated','成绩更新'],
  meeting:['Outlook meeting added','新增会议'],accepted:['Study plan accepted','已接受学习计划'],
  studied:['Study block complete','学习时段完成'],moved:['Study block moved','学习时段调整'],
  linked:['Document linked','文档已关联'],conflict:['Schedule conflict','日程冲突'],personal:['Personal status changed','个人状态变更']
};
export const questions=[
  ['What should I work on first?','先做什么？'],['What is due tomorrow?','明天交什么？'],
  ['Why prioritize this task?','为什么优先这项任务？'],['Help me prepare for physics','帮我复习物理'],
  ['What if I score 95% on my next assessment?','下次考95分会怎样？'],['Reschedule my study session','调整学习时间'],
  ['Make a plan for this week','制定本周计划'],['What changed since yesterday?','昨天以来有什么变化？']
];
export const scenarioKinds=['deadline','posted','grade','meeting'];
export function updateDetail(s,h) {
  const a=s.tasks.find(x=>x.id===h.id);
  return [h.kind==='grade' && s.courses[a?.course]?.name,a?.title,
    h.kind==='posted' && a && stamp(a.dueAt),h.detail].filter(Boolean).join(' · ');
}
const patterns=[/today|first|今天|先做/,/tomorrow|明天/,/prioriti|why|优先/,/physics|物理/,/95/,/reschedule|调整/,/plan|week|计划/,/changed|change|变化/];
export const scriptedProvider={
  brief(s) {
    const tasks=queue(s), overdue=tasks.filter(a=>a.dueAt<now(s));
    const assessment=tasks.filter(a=>['Quiz','Test'].includes(a.type) && a.dueAt>=now(s))
      .sort((x,y)=>x.dueAt-y.dueAt)[0];
    const grades=s.courses.map(c=>({id:c.id,grade:period(s,c.id).grade})).sort((a,b)=>a.grade-b.grade);
    const commitments=s.events.filter(e=>!e.allDay && e.endAt>now(s) && Academic.day(e.startAt)===s.today)
      .sort((a,b)=>a.startAt-b.startAt);
    return {tasks,overdue,assessment,commitments,minutes:tasks.reduce((sum,a)=>sum+remaining(s,a),0),
      risk:grades[0],conflicts:conflicts(s),next:tasks.find(a=>remaining(s,a))};
  },
  answer(s,input) {
    const t=(en,zh)=>text(s,en,zh);
    const b=this.brief(s), a=b.next;
    const session=s.sessions.filter(e=>!e.completed && e.endAt>now(s)).sort((x,y)=>x.startAt-y.startAt)[0];
    const task=x=>x.title+' · '+stamp(x.dueAt);
    const kind=input.includes('95')?4:patterns.findIndex(p=>p.test(input.toLowerCase()));
    switch(kind) {
      case 0:
        if(b.conflicts.length) return {message:t('A calendar overlap needs review.','请检查日程冲突。')+' '+b.conflicts.map(e=>e.title).join(' / '),route:'calendar',day:Academic.day(b.conflicts[0].startAt)};
        if(session && Academic.day(session.startAt)===s.today)
          return {message:t('Next study block','下个学习时段')+' · '+session.title+' · '+stamp(session.startAt),route:'session',id:session.id};
        // With no accepted block today, explain the highest-ranked task.
      case 2:
        if(!a) return {message:t('No open work.','暂无待办。')};
        return {message:task(a)+' · '+remaining(s,a)+' min. '+t('I ranked deadlines first, with extra lead time for harder, longer and higher-priority tasks.','根据截止日期排序，并为较难、较长或优先级高的任务预留时间。'),route:'task',id:a.id};
      case 1: {
        const due=b.tasks.filter(x=>Academic.day(x.dueAt)===Academic.advance(s.today,1));
        return {message:due.map(task).join(' • ') || t('No open deadlines tomorrow.','明天没有待办截止。'),route:'work',tab:'tomorrow'};
      }
      case 3: {
        const exam=s.tasks.find(x=>x.id==='force');
        if(!exam || exam.dueAt<now(s)) return {message:t('No upcoming physics test. Review your current assignments.','目前没有即将到来的物理考试，请查看当前作业。'),route:'work',tab:'open'};
        if(exam.done) return {message:t('Physics preparation marked complete.','物理复习已完成。'),route:'task',id:exam.id};
        return {message:task(exam)+' · '+remaining(s,exam)+' min. '+t('Draw a free-body diagram, solve two force problems, then check units and direction.','画受力图，解决两道力学题，然后检查单位和方向。'),route:'task',id:exam.id};
      }
      case 4: {
        const exam=/physics|物理/i.test(input)?s.tasks.find(x=>x.id==='force'):b.assessment;
        if (!exam || exam.done || exam.dueAt<now(s)) return {message:t('No upcoming assessment. Try Grade lab.','暂无考试，请试试成绩模拟。'),route:'grades'};
        const p=period(s,exam.course);
        const items=p.items.map(x=>x.id===exam.id?{...x,grade:x.max*0.95}:x);
        const next=GradeLab.project(items,p.weights);
        return {message:exam.title+t(' • 95%, assessment weight 70%',' • 95%，考试权重 70%')+' · '+p.grade.toFixed(2)+'% → '+next.toFixed(2)+'%',route:'grades',id:exam.course,assessment:exam.id};
      }
      case 5:return session?{message:session.title+' · '+stamp(session.startAt)+' · '+t('Review a new time before saving.','保存前请确认时间。'),route:'session',id:session.id}:
        {message:t('No upcoming accepted blocks. Preview a plan first.','没有即将开始的已接受时段，请先预览计划。'),route:'plan'};
      case 6:return {message:b.minutes+' min · '+(b.conflicts.length?t('Check overlaps and regenerate.','请检查冲突并重新生成。'):t('Review availability before generating.','生成前请确认空闲时间。')),route:'plan'};
      case 7: {
        const recent=s.history.filter(h=>h.at>=now(s)-86400000 && h.at<=now(s));
        const changes=recent.filter(h=>scenarioKinds.includes(h.kind));
        const lines=(changes.length?changes:recent.slice(0,3)).map(h=>
          [t(...historyLabels[h.kind]),updateDetail(s,h)].filter(Boolean).join(' · '));
        if(b.conflicts.length) lines.push(t('Check calendar overlaps.','请检查日程冲突。'));
        return {message:lines.join(' • ') || t('No recent changes','近期无变化'),route:'news'};
      }
      default:return {message:t('This scripted demo covers only the suggested questions.','此模拟演示仅支持建议的问题。')};
    }
  }
};
