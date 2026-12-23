// Read only fields on the existing grade and assignment responses. No extra API calls.
const id = value => (typeof value === 'string' || Number.isSafeInteger(value)) && String(value).trim()
  ? String(value).trim() : null;
const present = value => value != null && String(value).trim() !== '';
const number = value => present(value) && ['number','string'].includes(typeof value) &&
  Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : null;
const flag = v => [true,1,'1','true'].includes(v);
const list = v => Array.isArray(v) ? v : [];
const unsupported = x => flag(x?.drop_lowest) || Number(x?.drop_lowest)>0 ||
  flag(x?.equal_weight) || flag(x?.override) || flag(x?.is_override);
const assignmentPeriod = a => id(a.period_id ?? a.grading_period_id ?? a.grading_period);
const category = a => id(a.category_id ?? a.grading_category_id ?? a.grading_category);

export function catalogConflict(a,b) {
  return a.catalogConflict || b.catalogConflict || assignmentPeriod(a)!==assignmentPeriod(b) ||
    category(a)!==category(b) || number(a.max_points)!==number(b.max_points) ||
    flag(a.extra_credit)!==flag(b.extra_credit) || flag(a.is_final)!==flag(b.is_final);
}

export function gradePeriods(gs, assignments, display, status, partial) {
  const sectionId = String(gs.section_id);
  const periods = list(gs.period);
  const catalog = new Map(), ambiguous = new Set(), repeated = new Set(), owners = new Map();
  for(const a of assignments) {
    const key=String(a.id);
    if(a.catalogConflict || catalog.has(key) && catalogConflict(catalog.get(key),a)) ambiguous.add(key);
    catalog.set(key,a);
  }
  for(const key of ambiguous) catalog.delete(key);
  for(const p of periods) for(const a of list(p.assignment)) {
    const key=id(a.assignment_id);
    if(key && owners.has(key) && owners.get(key)!==p) repeated.add(key);
    owners.set(key,p);
  }
  const seen = new Set(periods.flatMap(p=>list(p.assignment).map(a=>id(a.assignment_id))));
  const periodIds = new Set(periods.map(p=>id(p.period_id)));
  const unplaced = assignments.some(a=>!seen.has(String(a.id)) &&
    (!assignmentPeriod(a) || !periodIds.has(assignmentPeriod(a))));
  return periods.map(p=>{
    const periodId = id(p.period_id);
    const issues = new Set();
    if(partial || !Array.isArray(p.assignment)) issues.add('partial');
    if(ambiguous.size) issues.add('conflict');
    if(unplaced) issues.add('unplaced');
    const unique = periodId && periods.filter(x=>id(x.period_id)===periodId).length===1;
    // The summary adapter reserves "final" and legacy zero for course totals.
    const comparable = unique && !['final','0'].includes(periodId);
    if(!comparable) issues.add('identity');
    const finals = list(gs.final_grade).filter(f=>comparable && id(f.period_id)===periodId);
    const scores = finals.filter(f=>present(f.grade));
    const final = scores[0] ?? finals[0];
    const conflict = scores.some(f=>String(f.grade)!==String(final.grade));
    if(conflict) issues.add('conflict');
    const categories = new Map();
    function addCategory(g, average) {
      const key = id(g.category_id ?? g.id);
      if(!key) { issues.add('identity'); return; }
      const old = categories.get(key);
      const weight = number(g.weight);
      const grade = average ? number(g.grade) : null;
      if((old?.weight!=null && weight!=null && old.weight!==weight) ||
         (old?.grade!=null && grade!=null && old.grade!==grade)) issues.add('conflict');
      if(unsupported(g) || (present(g.weight) && weight==null)) issues.add('rules');
      categories.set(key,{id:key,title:g.title || old?.title || 'Category '+key,
        grade:grade ?? old?.grade ?? null,weight:weight ?? old?.weight ?? null});
    }
    for(const g of list(gs.grading_category)) addCategory(g,false);
    for(const f of finals) for(const g of list(f.grading_category)) addCategory(g,true);
    const items = [], byId = new Map();
    function add(a, upcoming=false) {
      const key = id(upcoming ? a.id : a.assignment_id);
      // Period-specific rows can legitimately recur in a cumulative book.
      // Never transfer a catalog maximum across ambiguous period boundaries.
      const candidate=catalog.get(key);
      if(repeated.has(key)) issues.add('repeated');
      const info=repeated.has(key) && (!periodId || assignmentPeriod(candidate || {})!==periodId)
        ? null : candidate;
      const cat = category(a) ?? (info && category(info)) ?? null;
      if(!key) issues.add('identity');
      if(info && ((assignmentPeriod(info) && assignmentPeriod(info)!==periodId) ||
        (category(a) && category(info) && category(a)!==category(info)) ||
        (present(a.max_points) && present(info.max_points) && number(a.max_points)!==number(info.max_points))))
        issues.add('conflict');
      if(cat && !categories.has(cat)) addCategory({id:cat},false);
      const grade = upcoming || !present(a.grade) ? null : a.grade;
      const max = number(present(a.max_points)?a.max_points:info?.max_points);
      const dropped = flag(a.dropped) || flag(a.is_dropped);
      const extraCredit = flag(a.extra_credit) || flag(info?.extra_credit);
      const state = upcoming ? null : status(a);
      if(unsupported(a) || unsupported(info) || (present(a.exception) && !['0','1','2','3'].includes(String(a.exception))) ||
        extraCredit || flag(a.is_final) || flag(info?.is_final)) issues.add('rules');
      if(state!=='Excused' && !dropped && grade!=null && (!max || number(grade)==null)) issues.add('invalid');
      if(state && state!=='Excused') issues.add('exceptions');
      const label=display(a,key);
      const item={id:key,sectionId,periodId,categoryId:cat,category:categories.get(cat)?.title ?? null,
        title:info?.title || label.title,url:info?.url || label.url,grade,max,status:state,
        dropped,extraCredit,exception:id(a.exception),pending:flag(a.pending),dueAt:info?.dueAt ?? null,
        upcoming,comment:a.comment || null,when:a.timestamp ? a.timestamp*1000 : null};
      if(key && byId.has(key)) {
        const prev=byId.get(key);
        if(['grade','max','categoryId','status','dropped','extraCredit'].some(k=>String(prev[k])!==String(item[k]))) {
          issues.add('conflict');
          prev.grade=null;
          prev.conflict=true;
        }
        return;
      }
      if(key) byId.set(key,item);
      items.push(item);
    }
    for(const a of list(p.assignment)) add(a);
    for(const a of catalog.values()) {
      if(unique && assignmentPeriod(a)===periodId && !seen.has(String(a.id))) add(a,true);
    }
    const method = p.grading_method ?? gs.grading_method;
    if([gs,p,...finals].some(unsupported) || (method && !['weighted','points'].includes(method))) issues.add('rules');
    const cats=[...categories.values()];
    const weighted = method==='weighted' && cats.length && cats.every(c=>c.weight!=null) &&
      cats.some(c=>c.weight>0) && items.every(i=>i.categoryId || i.dropped || i.status==='Excused');
    const policy = ['rules','conflict','identity','invalid'].some(k=>issues.has(k)) ? null :
      method==='points' ? 'points' : weighted ? 'weighted' : null;
    return {sectionId,id:unique?periodId:null,periodId,start:number(p.start),end:number(p.end),
      weight:number(p.weight ?? final?.weight),title:p.period_title || 'Grading period',
      grade:conflict?null:scores[0]?.grade ?? null,categories:cats,policy,issues:[...issues],
      items:items.sort((x,y)=>(y.when || 0)-(x.when || 0))};
  });
}
