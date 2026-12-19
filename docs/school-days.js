// No-school days, half days and grading dates for high school students, from the official
// "2026-30 Troy School District Calendar-at-a-Glance", revision 06.29.26:
const SCHOOL_DAYS_SOURCE = 'https://resources.finalsite.net/images/v1787659232/troyk12mius/ffhur54paz2vx5kf4ium/2026-2030TSDCompactScheduleContactInfoCalendar.pdf';
// Shared by the API and browser. Only day() needs the dashboard language.
const SchoolDays = (() => {
  const names = {
    first: ['First day of school', '开学第一天'], last: ['Last day of school', '学年最后一天'],
    labor: ['Labor Day break', '劳动节假期'], talks: ['Conferences', '家长会'], staff: ['Staff training day', '教师培训日'],
    thanks: ['Thanksgiving break', '感恩节假期'], winter: ['Winter break', '寒假'], mlk: ['Martin Luther King Jr. Day', '马丁·路德·金纪念日'],
    exams: ['Exams', '期末考试'], mid: ['Mid-winter break', '冬季中期假'], fitr: ['Eid al-Fitr', '开斋节'], adha: ['Eid al-Adha', '宰牲节'],
    friday: ['Good Friday', '耶稣受难日'], spring: ['Spring break', '春假'], memorial: ['Memorial Day', '阵亡将士纪念日'],
    diwali: ['Diwali', '排灯节'], holi: ['Holi', '洒红节'],
    quarter: ['End of quarter', '季度结束'], semester: ['End of semester 1', '第一学期结束'],
    conflict: ['Conflicting schedules – check with school', '校历信息冲突，请向学校确认'],
    closed: ['No school', '不上课'], half: ['Half day', '半天课'],
    source: ['No-school and half-day labels: Troy School District calendar 2026–2030', '“不上课”和“半天课”标记来自特洛伊学区 2026–2030 校历'],
  };
  const text = (key) => names[key][lang === 'zh' ? 1 : 0];
  // kind, first day, last day (or null), name. Preschool- and kindergarten-only days are left out.
  const rows = [
    // 2026-27
    ['half', '2026-08-25', null, 'first'], ['closed', '2026-09-04', '2026-09-07', 'labor'], ['half', '2026-10-08', '2026-10-09', 'talks'],
    ['mark', '2026-10-29', null, 'quarter'], ['closed', '2026-10-30', null, 'staff'], ['closed', '2026-11-25', '2026-11-27', 'thanks'],
    ['closed', '2026-12-21', '2027-01-03', 'winter'], ['closed', '2027-01-18', null, 'mlk'], ['half', '2027-01-20', '2027-01-22', 'exams'],
    ['mark', '2027-01-22', null, 'semester'], ['closed', '2027-02-15', '2027-02-16', 'mid'], ['closed', '2027-03-10', null, 'fitr'],
    ['half', '2027-03-11', '2027-03-12', 'talks'], ['closed', '2027-03-26', null, 'friday'], ['closed', '2027-03-29', '2027-04-02', 'spring'],
    ['closed', '2027-05-17', null, 'adha'], ['closed', '2027-05-31', null, 'memorial'], ['half', '2027-06-01', '2027-06-03', null], ['mark', '2027-06-03', null, 'last'],
    // 2027-28
    ['half', '2027-08-31', null, 'first'], ['closed', '2027-09-03', '2027-09-06', 'labor'], ['half', '2027-10-07', '2027-10-08', 'talks'],
    ['closed', '2027-10-29', null, 'diwali'], ['mark', '2027-10-29', null, 'quarter'], ['closed', '2027-11-01', null, 'staff'],
    ['closed', '2027-11-24', '2027-11-26', 'thanks'], ['closed', '2027-12-20', '2028-01-03', 'winter'], ['closed', '2028-01-17', null, 'mlk'],
    ['half', '2028-01-19', '2028-01-21', 'exams'], ['mark', '2028-01-21', null, 'semester'], ['closed', '2028-02-21', '2028-02-22', 'mid'],
    ['half', '2028-03-16', '2028-03-17', 'talks'], ['closed', '2028-03-27', '2028-03-31', 'spring'], ['closed', '2028-04-14', null, 'friday'],
    ['closed', '2028-05-05', null, 'adha'], ['closed', '2028-05-29', null, 'memorial'], ['half', '2028-06-06', '2028-06-08', null], ['mark', '2028-06-08', null, 'last'],
    // 2028-29
    ['half', '2028-08-29', null, 'first'], ['closed', '2028-09-01', '2028-09-04', 'labor'], ['half', '2028-10-12', '2028-10-13', 'talks'],
    ['closed', '2028-10-17', null, 'diwali'], ['mark', '2028-10-30', null, 'quarter'], ['closed', '2028-10-31', null, 'staff'],
    ['closed', '2028-11-22', '2028-11-24', 'thanks'], ['closed', '2028-12-25', '2029-01-02', 'winter'], ['closed', '2029-01-15', null, 'mlk'],
    ['half', '2029-01-17', '2029-01-19', 'exams'], ['mark', '2029-01-19', null, 'semester'], ['closed', '2029-02-19', '2029-02-20', 'mid'],
    ['closed', '2029-03-01', null, 'holi'], ['half', '2029-03-15', '2029-03-16', 'talks'], ['closed', '2029-03-26', '2029-03-30', 'spring'],
    ['mark', '2029-04-03', null, 'quarter'], ['closed', '2029-04-24', null, 'adha'], ['closed', '2029-05-28', null, 'memorial'],
    ['half', '2029-06-04', '2029-06-06', null], ['mark', '2029-06-06', null, 'last'],
    // 2029-30
    ['half', '2029-08-28', null, 'first'], ['closed', '2029-08-31', '2029-09-03', 'labor'], ['half', '2029-10-11', '2029-10-12', 'talks'],
    ['closed', '2029-10-31', null, 'staff'], ['closed', '2029-11-05', null, 'diwali'], ['closed', '2029-11-21', '2029-11-23', 'thanks'],
    ['closed', '2029-12-24', '2030-01-06', 'winter'], ['half', '2030-01-16', '2030-01-18', 'exams'], ['mark', '2030-01-18', null, 'semester'],
    ['closed', '2030-01-21', null, 'mlk'], ['closed', '2030-02-05', null, 'fitr'], ['closed', '2030-02-18', '2030-02-19', 'mid'],
    ['closed', '2030-03-14', '2030-03-15', 'talks'], // printed as no school, unlike the half days of other years
    ['closed', '2030-03-20', null, 'holi'], ['closed', '2030-03-25', '2030-03-29', 'spring'], ['closed', '2030-04-19', null, 'friday'],
    ['closed', '2030-05-27', null, 'memorial'], ['half', '2030-06-04', '2030-06-06', null], ['mark', '2030-06-06', null, 'last'],
  ].map(([kind, from, to, name]) => ({ kind, from, to: to || from, name }));
  const lastDays = rows.filter(r=>r.name==='last');
  const publication = {
    provider:'troy-district', url:SCHOOL_DAYS_SOURCE, revision:'2026-06-29',
    terms:rows.filter(r=>r.name==='first').map((r,i)=>({
      first:r.from, last:lastDays[i].to,
    })),
  };
  const attendanceSources = Object.freeze(['troy-district','troy-high']);

  // Each source supplies explicit normalized all-day effects. Neither an empty
  // result nor the span between unrelated events establishes attendance.
  function resolve(date, feeds = [], schedule = publication, notices = rows, sources = attendanceSources) {
    if (!Academic.validDay(date)) throw Error('date');
    const printed = notices.filter(r=>r.from<=date && date<=r.to);
    const published = printed.find(r=>r.kind!=='mark')?.kind ?? null;
    const evidence = [], markers = [], coverage = [];
    for (const row of printed) {
      const ref = {provider:schedule.provider, revision:schedule.revision, name:row.name};
      if (row.kind==='mark') markers.push({...ref, grading:['quarter','semester'].includes(row.name)});
      else evidence.push({...ref, effect:row.kind});
    }
    const live = [];
    for (const provider of sources) {
      const feed = feeds.find(f=>f.id===provider);
      const freshness = feed?.syncedAt==null ? 'missing' : feed.stale ? 'stale' : 'fresh';
      coverage.push({provider, freshness, syncedAt:feed?.syncedAt ?? null, partial:!!feed?.partial});
      if (freshness!=='fresh') continue;
      for (const e of feed.events) {
        if (!e.allDay || !(e.startAt<=date && date<e.endAt) || !e.sync?.complete ||
            ['TENTATIVE','CANCELLED'].includes(e.original?.status)) continue;
        const ref = {provider,event:e.id,syncedAt:feed.syncedAt};
        if (e.category && e.category!=='event') markers.push({...ref,category:e.category,grading:!!e.grading || e.category==='grading'});
        if (!['closed','half'].includes(e.effect)) continue;
        const revision = provider===schedule.provider && !feed.partial && e.scheduleRevision>schedule.revision
          ? e.scheduleRevision : null;
        const notice = {...ref,effect:e.effect,title:e.title,revision};
        evidence.push(notice);
        live.push(notice);
      }
    }
    const effects = new Set(live.map(e=>e.effect));
    const revised = live.some(e=>e.revision) && effects.size===1;
    if (published && !revised) effects.add(published);
    const conflict = effects.size>1;
    const status = effects.size===1 ? [...effects][0] : 'unknown';
    const complete = coverage.every(f=>f.freshness==='fresh' && !f.partial);
    return {date,timezone:Academic.schoolZone,publication:schedule,
      inPublishedTerm:schedule.terms.some(t=>t.first<=date && date<=t.last),
      status,conflict,complete,stale:coverage.some(f=>f.freshness==='stale'),
      coverage,evidence,markers,published,revised,emergencyFeedVerified:false};
  }

  function day(date, feeds = []) {
    const result = resolve(date,feeds);
    const {published,status,conflict} = result;
    const labels = result.markers.filter(m=>m.name).map(m=>text(m.name));
    const print = result.evidence.find(e=>!e.event);
    if (published && (conflict || status===published) && print?.name) labels.unshift(text(print.name));
    if (conflict) return {kind:'mark',title:text('conflict'),name:labels.join(' · ')};
    if (status==='unknown') return labels.length ? {kind:'mark',title:labels.join(' · '),name:''} : null;
    if (status!==published) labels.unshift(result.evidence.find(e=>e.event && e.effect===status)?.title);
    return {kind:status,title:text(status),name:labels.filter(Boolean).join(' · ')};
  }
  return { resolve, day, rows, attendanceSources, source: () => text('source') };
})();
if (typeof document === 'undefined') globalThis.SchoolDays = SchoolDays;
