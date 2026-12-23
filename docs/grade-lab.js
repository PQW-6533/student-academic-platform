// One isolated draft per grading period. Nothing here has a provider or storage handle.
globalThis.GradeLab = (() => {
  const valid = n => Number.isFinite(n) && n >= 0;
  function project(rows, weights = null) {
    const groups = new Map();
    for (const r of rows) {
      if (locked(r) || r.include === false || r.grade==null) continue;
      if(!valid(r.grade) || !valid(r.max) || !r.max) return null;
      const key = weights ? r.category : '*';
      const g = groups.get(key) || {score:0, total:0};
      g.score += r.grade;
      g.total += r.max;
      groups.set(key,g);
    }
    let numerator = 0, denominator = 0;
    for (const [key,g] of groups) {
      const weight = weights ? weights.get(key) : 1;
      if (!valid(weight)) return null;
      numerator += weight * (g.score / g.total);
      denominator += weight;
    }
    const result=100*numerator/denominator;
    return denominator && Number.isFinite(result) ? result : null;
  }
  // With the new denominator fixed, the projection is affine in the new score,
  // even when the added assessment activates a previously empty category.
  function required(rows, weights, category, max, target) {
    if (!valid(max) || !max || !valid(target) || target > 100) return null;
    const at = grade => project([...rows,{category,max,grade}],weights);
    const low = at(0), high = at(max);
    if (low == null || high == null) return null;
    if (target <= low + 1e-10) return 0;
    if (target > high + 1e-10) return Infinity;
    return Math.min(max, max * ((target-low)/(high-low)));
  }
  // Numeric strings can occur in REST responses. Null and whitespace are not zeros.
  const number = v => (typeof v==='number' || typeof v==='string' && v.trim()) && valid(Number(v)) ? Number(v) : null;
  const locked = r => r.status==='Excused' || r.dropped || r.conflict;
  function requiredFor(rows,weights,row,target) {
    if(!row || locked(row) || row.include===false || !rows.includes(row)) return null;
    return required(rows.filter(r=>r!==row),weights,row.category,row.max,target);
  }
  function compare(p,baselineRows,rows,weights) {
    const official=number(p.grade), baseline=project(baselineRows,weights), projected=project(rows,weights);
    // Half of the last displayed decimal, capped at half a percentage point.
    const tolerance=0.5 * 10**-Math.min(2,String(p.grade).split('.')[1]?.length || 0);
    const matches=official!=null && baseline!=null && Math.abs(baseline-official)<=tolerance+1e-9;
    return {official,baseline,projected,matches,
      delta:baseline==null || projected==null?null:projected-baseline};
  }

  const periodKey=(p,index)=>p.temporary ? JSON.stringify(['manual',p.sectionId]) : p.id!=null ? JSON.stringify([p.sectionId,p.id]) :
    p.live ? JSON.stringify(['unstable',index,p.sectionId,p.title]) : index;
  const categoryKey=c=>'category:'+String(c);
  const signature=r=>JSON.stringify([r.grade,r.max,r.status,r.dropped,r.conflict,r.category,r.extraCredit]);
  function model(p) {
    const labels=new Map();
    for(const c of p.categories || []) if(c.id!=null) labels.set(categoryKey(c.id),c.title);
    const baseline=p.items.map((i,n)=>{
      const category=i.categoryId!=null?categoryKey(i.categoryId):i.category || '';
      if(!labels.has(category)) labels.set(category,i.category || '');
      return {...i,key:i.id!=null?'item:'+i.id:'row:'+n,category,
        grade:number(i.grade),max:number(i.max),include:!locked(i)};
    });
    const weights=new Map(p.weights || []);
    if(p.policy==='weighted') for(const c of p.categories) weights.set(categoryKey(c.id),c.weight);
    const policy=JSON.stringify([p.policy,p.weight,[...weights].sort(),(p.categories||[]).map(c=>[c.id,c.weight]).sort(),
      (p.issues||[]).includes('rules')]);
    return {baseline,labels,weights,policy};
  }

  // Each owner is a course object scoped to the current authenticated dashboard.
  // Reconcile *all* periods, including edits in tabs that are not visible.
  function reconcile(session,periods) {
    const seen=new Set();
    session.removed ??= new Set();
    // A partial snapshot cannot disprove an earlier score, policy or period.
    // Keep each open draft on its last reliable input until a complete refresh.
    const partial=periods.some(p=>p.live && !p.temporary && p.issues?.includes('partial') || p.unavailable);
    if(partial) {
      const stale=p=>({...p,issues:[...new Set([...(p.issues||[]),'partial'])],cached:true});
      const visible=periods.filter(p=>!p.temporary).map((p,i)=>{
        const key=periodKey(p,i);
        seen.add(key);
        const prior=session.drafts.get(key)?.source;
        return prior ? stale(prior) : p;
      });
      for(const [key,d] of session.drafts) {
        if(!seen.has(key) && d.source && !d.source.temporary) visible.push(stale(d.source));
      }
      return visible.length?visible:periods;
    }
    periods.forEach((p,index)=>{
      const key=periodKey(p,index);
      seen.add(key);
      const d=session.drafts.get(key);
      if(!d || !p.live) return;
      const next=model(p);
      const fingerprint=JSON.stringify(p.items);
      if(d.fingerprint!==fingerprint && (p.id==null || next.baseline.some(r=>r.id==null) || d.baseline.some(r=>r.id==null))) {
        session.drafts.delete(key);
        session.removed.add(key);
        return;
      }
      const fresh=new Map(next.baseline.map(r=>[r.key,r]));
      const previousKeys=new Set(d.baseline.map(r=>r.key));
      if(next.baseline.some(r=>r.grade!=null && !previousKeys.has(r.key))) d.review=true;
      for(const old of d.baseline) {
        const current=fresh.get(old.key);
        if(!current || signature(current)!==signature(old)) {
          const edited=d.rows.find(r=>r.key===old.key);
          if(edited) edited.changes={};
          if(d.goalKey===old.key) d.goalKey=null;
          d.review=true;
        }
      }
      if(d.sourcePolicy!==next.policy) {
        d.review=true;
        if(!d.manual) {
          d.weights=next.weights;
          d.weighted=p.policy==='weighted';
        }
      }
      if(d.official!==number(p.grade)) d.review=true;
      // Advance even when no calculator is mounted between two refreshes.
      prepare(p,d);
    });
    for(const key of session.drafts.keys()) {
      if(!periods.length && session.drafts.get(key).source?.temporary) continue;
      if(!seen.has(key)) {session.drafts.delete(key);session.removed.add(key);}
    }
    return periods;
  }
  function prepare(p,prior) {
    const source=model(p);
    const d=prior || {weights:source.weights,weighted:p.policy==='weighted' || !!p.weights,rows:[],
      target:90,max:100,goalMax:100,name:'',custom:new Set()};
    const edits=new Map(d.rows.map(r=>[r.key,r.changes]));
    if(!p.cached) d.source=p;
    d.baseline=source.baseline;
    d.fingerprint=JSON.stringify(p.items);
    d.official=number(p.grade);
    d.sourcePolicy=source.policy;
    const rows=source.baseline.map(i=>{
      const changes=edits.get(i.key) || {};
      return {...i,changes,...changes};
    });
    d.rows=[...d.rows.filter(r=>r.future),...rows];
    const labels=source.labels;
    for(const c of d.custom) labels.set(c,c.slice(7));
    for(const c of d.rows.map(r=>r.category)) if(!labels.has(c)) {
      labels.set(c,c);
      d.review=true;
      d.manual=true;
    }
    for(const c of (p.weights || new Map()).keys()) labels.set(c,c);
    if(!labels.size) labels.set('','');
    d.labels=labels;
    for(const c of labels.keys()) if(!d.weights.has(c)) d.weights.set(c,p.live?null:1);
    for(const field of ['category','goalCategory']) if(!labels.has(d[field])) d[field]=labels.keys().next().value;
    return d;
  }
  // A manually assigned category is a modeling assumption. Apply it on
  // both sides of the comparison while keeping provider scores immutable.
  function modeledBaseline(d) {
    const assigned=new Map(d.rows.filter(r=>!r.future).map(r=>[r.key,r.category]));
    return d.baseline.map(r=>({...r,category:assigned.get(r.key) ?? r.category}));
  }
  const escape = v => String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  // Scoped to the owning course object. A new account or reload cannot reuse a draft.
  const sessions=new WeakMap();
  function mount(root,periods,language,owner=periods,focusId=null) {
    const t=(en,zh)=>language==='zh'?zh:en;
    const pct=v=>Number.isFinite(v)?v.toFixed(2)+'%':'—';
    if(!sessions.has(owner)) sessions.set(owner,{index:0,drafts:new Map()});
    const session=sessions.get(owner);
    periods=reconcile(session,periods);
    const el=selector=>root.querySelector(selector);
    function draw(index) {
      session.index=index;
      const p=periods[index];
      const key=periodKey(p,index);
      session.selected=key;
      const d=prepare(p,session.drafts.get(key));
      session.drafts.set(key,d);
      if(session.removed.delete(key)) d.review=true;
      const cats=[...d.labels.keys()];
      const label=c=>{
        const name=d.labels.get(c);
        if(!name) return t('Uncategorized','未分类');
        return cats.some(other=>other!==c && d.labels.get(other)===name)?name+' ('+c+')':name;
      };
      const states={Excused:t('Excused','豁免'),Pending:t('Pending','待定'),Missing:t('Missing','缺交'),Incomplete:t('Incomplete','未完成')};
      function state(r) {
        const note=r.conflict?t('Conflicting scores','成绩冲突'):r.dropped?t('Dropped','已剔除'):states[r.status] ||
          (r.future?t('Hypothetical','假设'):r.grade==null?t('Ungraded','未评分'):'');
        return note?' · '+note:'';
      }
      const choices=d.rows.filter(r=>!locked(r));
      if(p.live) {
        const rank=r=>r.grade!=null?3:r.dueAt>=Date.now()?0:r.dueAt==null?1:2;
        choices.sort((a,b)=>rank(a)-rank(b) || (a.dueAt??Infinity)-(b.dueAt??Infinity));
      }
      const active=choices.find(r=>r.key===(focusId!=null?'item:'+focusId:d.key)) ||
        (!p.live && choices.find(r=>r.grade==null && r.category==='Assessments')) || choices.find(r=>r.grade==null) || choices[0];
      focusId=null;
      d.key=active?.key;
      const field=(key,value,label)=>`<input type="number" min="0" step="any" inputmode="decimal" aria-label="${escape(label)}" data-field="${key}" value="${Number.isFinite(value)?value:''}">`;
      function editor(r) {
        const i=d.rows.indexOf(r);
        return `<div class="lab-row"><label><input type="checkbox" data-include="${i}" ${r.include?'checked':''}>${t('Include','计入')} · ${escape(label(r.category))}</label>
          <span>${field('grade-'+i,r.grade,r.title)} / ${field('max-'+i,r.max,r.title+' '+t('maximum','满分'))}</span></div>`;
      }
      const selectCategory=(key,selected=d[key])=>`<select data-category="${key}" aria-label="${t('Category','类别')}">${cats.map((c,i)=>`<option value="${i}" ${c===selected?'selected':''}>${escape(label(c))}</option>`).join('')}</select>`;
      const editControls=active && p.live?`<div class="lab-tools">
        <label>${t('Score %','得分 %')} ${field('percent',active.max && active.grade!=null?100*active.grade/active.max:null,t('Score %','得分 %'))}</label>
        ${d.weighted?selectCategory('row',active.category):''}
        <button class="chip" data-undo>${active.future?t('Remove assessment','删除模拟作业'):t('Reset this edit','重置本项')}</button>
      </div>`:'';
      const unscored=new Set(d.baseline.filter(r=>r.grade==null).map(r=>r.key));
      const ungraded=choices.filter(r=>r.future || unscored.has(r.key));
      const goalRow=ungraded.find(r=>r.key===d.goalKey);
      const periodLabel=(a,i)=>periods.some(other=>other!==a && other.title===a.title)
        ? a.title+' ('+(a.id ?? '#'+(i+1))+')' : a.title;
      const titles=new Set(), duplicateTitles=new Set();
      for(const r of choices) {
        if(titles.has(r.title)) duplicateTitles.add(r.title);
        titles.add(r.title);
      }
      const assessmentLabel=r=>r.title+(duplicateTitles.has(r.title)
        ? ' ('+(r.id ?? '#'+(choices.indexOf(r)+1))+')':'');
      root.innerHTML=`<div class="grade-lab ${p.live?'live-lab':''}">
        <div><select data-period aria-label="${t('Period','学期')}">${periods.map((a,i)=>`<option value="${i}" ${i===index?'selected':''}>${escape(periodLabel(a,i))}</option>`).join('')}</select>
        <button type="button" class="chip" data-reset>${t('Reset scenario','重置方案')}</button></div>
        <div data-result aria-live="polite"></div>
        <small>${t('Local estimate only. Official scores stay unchanged.','仅本地估算，官方成绩不变。')}</small>
        ${p.live?`<div data-warning role="status"></div>${d.review?'<button class="chip" data-reviewed>'+t('I reviewed these changes','已复核更改')+'</button>':''}`:''}
        ${active?`<label>${t('1. Choose an assessment','1. 选择任务')}
          <select data-assessment>${choices.map((r,i)=>`<option value="${i}" ${active===r?'selected':''}>${escape(p.live?assessmentLabel(r)+state(r):r.title)}</option>`).join('')}</select></label>
          <b>${t('2. Try a score in points / maximum','2. 输入模拟得分 / 满分')}</b>
          ${editor(active)}${editControls}<small data-percent></small>`:`<p>${t('Add an assessment below to get started.','请先添加测验。')}</p>`}
        <details data-extra ${!active || d.extra?'open':''}><summary>${t('Add a future assessment','添加未来测验')}</summary>
        <input data-name maxlength="100" aria-label="${t('Assessment title','名称')}" value="${escape(d.name)}" placeholder="${t('Assessment title','名称')}">
        ${selectCategory('category')}<label>${t('Maximum','满分')} ${field('max',d.max,t('Maximum','满分'))}</label>
        <button type="button" class="chip" data-add>${t('Add assessment','添加测验')}</button></details>
        <details data-goal ${d.goal?'open':''}><summary>${t('What do I need for a target grade?','达到目标需要几分？')}</summary>
        ${p.live?`<label>${t('Solve for','计算对象')}<select data-solve>
          <option value="">${t('One additional assessment','另加一次测验')}</option>
          ${ungraded.map((r,i)=>`<option value="${i}" ${r===goalRow?'selected':''}>${escape(assessmentLabel(r))}</option>`).join('')}
        </select></label>`:''}
        <p>${goalRow?t('Replaces this score in the scenario.','在模拟中替换此分数。'):t('For one additional assessment after the scores above.','在当前模拟基础上，再增加一次测验。')}</p>
        <label>${t('Target %','目标 %')} ${field('target',d.target,t('Target','目标'))}</label>
        ${goalRow?'':`${selectCategory('goalCategory')}<label>${t('Maximum','满分')} ${field('goalMax',d.goalMax,t('Maximum','满分'))}</label>`}
        <output aria-live="polite"></output></details>
        <details data-policy ${d.policy?'open':''}><summary>${t('Grading settings','评分设置')} · ${d.weighted?t('Weighted','加权'):t('Points','总分')}</summary>
        <p>${t('Points divide total earned by total possible. Weights combine category percentages in proportion to their weights. Verify your teacher’s policy. Blank scores, excused or dropped work and empty groups are excluded. Scored items need a positive maximum.','总分法用总得分除以总满分。加权法按权重合并各类百分比。请核实教师规则。空白成绩、豁免项、剔除项及空类别不计入。已评分项目须有正数满分。')}</p>
        ${p.live?`<label>${t('New category','新类别')} <input data-newcat maxlength="80"></label>
        <button class="chip" data-create>${t('Add category','添加类别')}</button>
        <button class="chip" data-assume>${t('Use current assumptions','使用当前假设')}</button>`:''}
        <select data-method aria-label="${t('Method','算法')}"><option>${t('Total points','总分')}</option><option ${d.weighted?'selected':''}>${t('Relative weights','相对权重')}</option></select>
        ${d.weighted?cats.map((c,i)=>`<label>${escape(label(c))} ${field('weight-'+i,d.weights.get(c),label(c))}</label>`).join(''):''}</details>
        ${p.live?`<details><summary>${t('Category projections','分类预测')}</summary><div data-groups></div></details>`:''}
        <details data-history ${d.history?'open':''}><summary>${t('Other scores and history','其他成绩及历史')}</summary>
        ${d.rows.filter(r=>r!==active).map(r=>`<div>${escape(r.title)} ${locked(r)?escape(state(r)):editor(r)}</div>`).join('') || '—'}</details>
        </div>`;
      function calculate() {
        const weights=d.weighted?d.weights:null;
        const unchanged=modeledBaseline(d);
        const {official,baseline,projected,matches,delta}=compare(p,unchanged,d.rows,weights);
        const invalid=d.rows.some(r=>r.include && (r.invalidGrade || r.invalidMax || (r.grade!=null && !r.max))) ||
          (weights && !cats.some(c=>weights.get(c)>0));
        const diff=invalid || delta==null?'—':(delta>0?'+':'')+delta.toFixed(2)+t(' pp',' 个百分点');
        const stats=[[t('Official','官方'),pct(official)]];
        if(p.live) stats.push([t('Baseline','模型基准'),pct(baseline)]);
        stats.push([t('Projected','预测'),pct(invalid?null:projected)],[t('Change','变化'),diff]);
        el('[data-result]').innerHTML=stats.map(([name,value])=>`<span>${name}<b>${value}</b></span>`).join('');
        if(p.live) {
          const issues=new Set(p.issues);
          const mode=d.weighted?t('weighted categories','分类加权'):t('points','总分');
          const description=d.manual?t('Student assumptions','自设假设'):p.policy?t('Provider method','平台评分方式'):t('Unknown policy · trial only','规则未知 · 仅供试算');
          const notes=[];
          if(!matches) notes.push(official==null || baseline==null?
            t('Insufficient data to verify the period grade.','缺少数据，无法核对学期成绩。'):
            t('Baseline differs from Schoology. Check weights, missing scores and exclusions.','基准与官方成绩不符。请核对权重、缺交与排除项。'));
          if(issues.has('partial')) notes.push(t('Incomplete or stale gradebook.','成绩簿不完整或过期。'));
          if(issues.has('unplaced')) notes.push(t('Some assignments lack a matching period and were omitted.','部分作业无法匹配学期，已略过。'));
          if(issues.has('identity')) notes.push(t('Some identifiers are missing or ambiguous.','部分标识缺失或有歧义。'));
          if(issues.has('repeated')) notes.push(t('Work appears in multiple periods. Check each period separately.','作业出现在多个学期中，请分别核对。'));
          if(issues.has('conflict')) notes.push(t('Conflicting provider records. Check the source.','平台记录冲突，请核对。'));
          if(issues.has('exceptions')) notes.push(t('Missing, incomplete or pending work counts only with a numeric score.','缺交、未完成或待定作业仅在有数值分数时计入。'));
          if(issues.has('rules') || issues.has('invalid')) notes.push(t('Unsupported rules or invalid scores. Verify with your teacher.','存在不支持的规则或无效分数，请与老师核实。'));
          if(invalid || (weights && d.rows.some(r=>r.include && r.grade!=null && !valid(weights.get(r.category))))) notes.push(t('Check scores, positive maxima and all weights.','请检查得分、正数满分与各项权重。'));
          if(p.cached) notes.push(t('Showing the last available snapshot. Edits are retained until sync succeeds.','暂时显示上次成绩，已保留修改，等待同步成功。'));
          if(d.review) notes.push(t('Source changed. Review retained edits. Conflicting or removed edits were cleared.','原始记录已更改。请复核保留的修改，冲突或已删除的修改已清除。'));
          const groups=cats.map(c=>{
            const original=(p.categories||[]).find(g=>categoryKey(g.id)===c);
            const before=project(unchanged.filter(r=>r.category===c));
            const after=project(d.rows.filter(r=>r.category===c));
            if(original?.grade!=null && (before==null || Math.abs(before-original.grade)>0.5))
              notes.push(label(c)+t(' differs from the official category average.','与官方分类平均分不符。'));
            return `<p><b>${escape(label(c))}</b> · ${t('Official','官方')} ${pct(original?.grade)} · ${t('Baseline → projected','基准 → 预测')} ${pct(before)} → ${pct(invalid?null:after)}</p>`;
          });
          el('[data-groups]').innerHTML=groups.join('');
          const uncertainty=notes.length || d.manual || !p.policy;
          const banner=el('[data-warning]');
          banner.className=uncertainty?'lab-warning':'hint';
          banner.textContent=[description+' · '+mode,uncertainty?t('Uncertain estimate','估算存在不确定性'):t('Baseline matches within rounding','基准在舍入范围内一致'),
            t('Change is measured from the baseline.','变化相对模型基准计算。'),...notes].join(' ');
        }
        if(p.live && active) el('[data-field=percent]').disabled=!(active.max>0);
        if(active) el('[data-percent]').textContent=!active.include?t('Excluded','未计入'):
          valid(active.grade) && active.max>0?active.grade+' / '+active.max+' = '+pct(100*active.grade/active.max):t('Enter points earned and a positive maximum. For example, 18 / 20 = 90%.','请输入模拟得分和正数满分，例如 18 / 20 = 90%。');
        const score=invalid || (!goalRow && weights && !valid(weights.get(d.goalCategory)))?null:goalRow?requiredFor(d.rows,weights,goalRow,d.target):required(d.rows,weights,d.goalCategory,d.goalMax,d.target);
        el('output').textContent=t('Needed','所需得分')+' · '+(score==null?t('Check inputs, inclusion and weights','请核对输入、计入状态和权重'):score===Infinity?t('Impossible without extra credit','需要额外加分'):Math.ceil(score*100-1e-8)/100+' / '+(goalRow?.max ?? d.goalMax));
      }
      for(const key of ['extra','goal','history','policy']) {
        const node=el('[data-'+key+']');
        node.ontoggle=()=>{if(root.contains(node)) d[key]=node.open;};
      }
      el('[data-period]').onchange=e=>draw(+e.target.value);
      el('[data-reset]').onclick=()=>{session.drafts.delete(key);draw(index);};
      const reviewed=el('[data-reviewed]');
      if(reviewed) reviewed.onclick=()=>{d.review=false;reviewed.remove();calculate();};
      if(active) el('[data-assessment]').onchange=e=>{
        d.key=choices[+e.target.value].key;
        draw(index);
        el('[data-assessment]').focus();
      };
      el('[data-method]').onchange=e=>{d.manual=true;d.weighted=!!e.target.selectedIndex;d.policy=true;draw(index);};
      el('[data-add]').onclick=()=>{
        if(!valid(d.max) || !d.max) return el('[data-field=max]').focus();
        d.key=Symbol();
        d.rows.unshift({key:d.key,future:true,title:d.name.trim()||t('Future assignment','未来作业'),category:d.category,grade:null,max:d.max,include:true,changes:{}});
        d.name='';d.extra=false;
        draw(index);
        el('[data-field=grade-0]').focus();
      };
      if(p.live) {
        el('[data-solve]').onchange=e=>{
          d.goalKey=ungraded[e.target.value]?.key;
          d.goal=true;
          draw(index);
        };
        el('[data-create]').onclick=()=>{
          const name=el('[data-newcat]').value.trim();
          if(!name) return el('[data-newcat]').focus();
          d.custom.add('custom:'+name);
          d.manual=d.policy=d.weighted=true;
          draw(index);
        };
        el('[data-assume]').onclick=()=>{d.manual=true;calculate();};
        if(active) el('[data-undo]').onclick=()=>{
          if(active.future) {
            d.rows=d.rows.filter(r=>r!==active);
            if(d.goalKey===active.key) d.goalKey=null;
            d.key=null;
          } else active.changes={};
          draw(index);
        };
      }
      root.oninput=({target:x})=>{
        if(x.hasAttribute('data-name')) d.name=x.value;
        if(x.hasAttribute('data-category')) {
          if(x.dataset.category==='row') {
            active.changes.category=active.category=cats[+x.value];
            d.manual=true;
            draw(index);
            return;
          }
          d[x.dataset.category]=cats[+x.value];
        }
        if(x.dataset.include!=null) {
          const row=d.rows[x.dataset.include];
          row.changes.include=row.include=x.checked;
        }
        if(x.dataset.field) {
          const [key,i]=x.dataset.field.split('-'),value=number(x.value);
          if(key==='weight') { d.manual=true; d.weights.set(cats[i],value); }
          else if(key==='percent') {
            const score=value!=null && active.max>0?value*active.max/100:null;
            active.changes.grade=active.grade=score;
            active.changes.invalidGrade=active.invalidGrade=x.validity.badInput || x.value!=='' && !valid(score);
            el('[data-field="grade-'+d.rows.indexOf(active)+'"]').value=score??'';
          } else if(i==null) {
            d[key]=value;
          } else {
            const row=d.rows[i];
            row.changes[key]=row[key]=value;
            const flag=key==='grade'?'invalidGrade':'invalidMax';
            row.changes[flag]=row[flag]=x.validity.badInput || x.value!=='' && (!valid(value) || key==='max' && !value);
            if(row===active && p.live) {
              const percent=el('[data-field=percent]');
              percent.value=row.max && value!=null && row.grade!=null?+(100*row.grade/row.max).toFixed(6):'';
            }
          }
        }
        calculate();
      };
      calculate();
    }
    const activeIndex=periods.findIndex((p,i)=>periodKey(p,i)===session.selected);
    draw(activeIndex>=0?activeIndex:0);
  }
  function sync(owner,periods) {
    const session=sessions.get(owner);
    if(session) reconcile(session,periods);
  }
  return {sync,project,required,requiredFor,compare,modeledBaseline,prepare,reconcile,periodKey,mount};
})();
