// One isolated draft per grading period. Nothing here has a provider or storage handle.
globalThis.GradeLab = (() => {
  const valid = n => Number.isFinite(n) && n >= 0;
  function project(rows, weights = null) {
    const groups = new Map();
    for (const r of rows) {
      if (r.status === 'Excused' || r.include === false || !valid(r.grade) || !valid(r.max) || !r.max) continue;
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
    return denominator ? 100 * numerator / denominator : null;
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
    return Math.min(max, max * (target-low)/(high-low));
  }
  const number = v => v == null || String(v).trim()==='' ? null : Number(v);
  const escape = v => String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  // Scoped to the owning course object. A new account or reload cannot reuse a draft.
  const sessions=new WeakMap();
  function mount(root,periods,language,owner=periods,focusId=null) {
    const t=(en,zh)=>language==='zh'?zh:en;
    const pct=v=>Number.isFinite(v)?v.toFixed(2)+'%':'—';
    if(!sessions.has(owner)) sessions.set(owner,{index:0,drafts:new Map()});
    const session=sessions.get(owner);
    const el=selector=>root.querySelector(selector);
    function draw(index) {
      session.index=index;
      const p=periods[index];
      const other=t('Other','其他');
      let d=session.drafts.get(index);
      if(!d) {
        d={weights:new Map(p.weights),weighted:!!p.weights,rows:[],target:90,max:100,category:0,name:''};
        session.drafts.set(index,d);
      }
      // Keep only fields explicitly changed by the student when provider grades change.
      const prior=new Map(d.rows.map(r=>[r.key,r]));
      const rows=p.items.map((i,n)=>{
        const key=i.id ?? n;
        const old=prior.get(key);
        const row={key,title:i.title,category:i.category || other,status:i.status,grade:number(i.grade),
          max:number(i.max),include:i.status!=='Excused',changes:old?.changes || {}};
        return Object.assign(row,row.changes);
      });
      d.rows=[...d.rows.filter(r=>r.future),...rows];
      const cats=[...new Set([...d.rows.map(r=>r.category),...(p.categories||[]).map(c=>c.title),...d.weights.keys()])];
      if(!cats.length) cats.push(other);
      for(const c of cats) if(!d.weights.has(c)) d.weights.set(c,1);
      const choices=d.rows.filter(r=>r.status!=='Excused');
      const active=choices.find(r=>r.key===(focusId??d.key)) ||
        choices.find(r=>r.grade==null && r.category==='Assessments') || choices.find(r=>r.grade==null) || choices[0];
      focusId=null;
      d.key=active?.key;
      const field=(key,value,label)=>`<input type="number" min="0" step="any" inputmode="decimal" aria-label="${escape(label)}" data-field="${key}" value="${Number.isFinite(value)?value:''}">`;
      function editor(r) {
        const i=d.rows.indexOf(r);
        return `<div class="lab-row"><label><input type="checkbox" data-include="${i}" ${r.include?'checked':''}>${t('Include','计入')} · ${escape(r.category)}</label>
          <span>${field('grade-'+i,r.grade,r.title)} / ${field('max-'+i,r.max,r.title+' '+t('maximum','满分'))}</span></div>`;
      }
      const selectCategory=()=>`<select data-category aria-label="${t('Category','类别')}">${cats.map((c,i)=>`<option value="${i}" ${i===d.category?'selected':''}>${escape(c)}</option>`).join('')}</select>`;
      root.innerHTML=`<div class="grade-lab">
        <div><select data-period aria-label="${t('Period','学期')}">${periods.map((a,i)=>`<option value="${i}" ${i===index?'selected':''}>${escape(a.title)}</option>`).join('')}</select>
        <button type="button" class="chip" data-reset>${t('Reset scenario','重置方案')}</button></div>
        <div data-result aria-live="polite"></div>
        <small>${t('Local estimate only. Official scores stay unchanged.','仅本地估算，官方成绩不变。')}</small>
        ${active?`<label>${t('1. Choose an assessment','1. 选择任务')}
          <select data-assessment>${choices.map((r,i)=>`<option value="${i}" ${active===r?'selected':''}>${escape(r.title)}</option>`).join('')}</select></label>
          <b>${t('2. Try a score in points / maximum','2. 输入模拟得分 / 满分')}</b>
          ${editor(active)}<small data-percent></small>`:`<p>${t('Add an assessment below to get started.','请先添加测验。')}</p>`}
        <details data-extra ${!active || d.extra?'open':''}><summary>${t('Add a future assessment','添加未来测验')}</summary>
        <input data-name maxlength="100" aria-label="${t('Assessment title','名称')}" value="${escape(d.name)}" placeholder="${t('Assessment title','名称')}">
        ${selectCategory()}<label>${t('Maximum','满分')} ${field('max',d.max,t('Maximum','满分'))}</label>
        <button type="button" class="chip" data-add>${t('Add assessment','添加测验')}</button></details>
        <details data-goal ${d.goal?'open':''}><summary>${t('What do I need for a target grade?','达到目标需要几分？')}</summary>
        <p>${t('For one additional assessment after the scores above.','在当前模拟基础上，再增加一次测验。')}</p>
        <label>${t('Target %','目标 %')} ${field('target',d.target,t('Target','目标'))}</label>
        ${selectCategory()}<label>${t('Maximum','满分')} ${field('max',d.max,t('Maximum','满分'))}</label>
        <output aria-live="polite"></output></details>
        <details data-policy ${d.policy?'open':''}><summary>${t('Grading settings','评分设置')} · ${d.weighted?t('Weighted','加权'):t('Points','总分')}</summary>
        <p>${t('Points divide total earned by total possible. Weights combine category percentages in proportion to their weights. Verify your teacher’s policy. Blank scores, excused work, zero totals and empty groups are excluded.','总分法用总得分除以总满分。加权法按权重合并各类百分比。请核实教师规则。空白、豁免、零满分及空类别不计入。')}</p>
        <select data-method aria-label="${t('Method','算法')}"><option>${t('Total points','总分')}</option><option ${d.weighted?'selected':''}>${t('Relative weights','相对权重')}</option></select>
        ${d.weighted?cats.map((c,i)=>`<label>${escape(c)} ${field('weight-'+i,d.weights.get(c),c)}</label>`).join(''):''}</details>
        <details data-history ${d.history?'open':''}><summary>${t('Other scores and history','其他成绩及历史')}</summary>
        ${d.rows.filter(r=>r!==active).map(r=>`<div>${escape(r.title)} ${r.status==='Excused'?t('Excused','豁免'):editor(r)}</div>`).join('') || '—'}</details>
        </div>`;
      function calculate() {
        const weights=d.weighted?d.weights:null;
        const current=number(p.grade),next=project(d.rows,weights);
        const delta=Number.isFinite(current) && next!=null?next-current:null;
        const diff=delta==null?'—':(delta>0?'+':'')+delta.toFixed(2)+t(' pp',' 个百分点');
        el('[data-result]').innerHTML=[[t('Official','官方'),pct(current)],[t('Projected','预测'),pct(next)],[t('Change','变化'),diff]]
          .map(([label,value])=>`<span>${label}<b>${value}</b></span>`).join('');
        if(active) el('[data-percent]').textContent=!active.include?t('Excluded','未计入'):
          valid(active.grade) && active.max>0?active.grade+' / '+active.max+' = '+pct(100*active.grade/active.max):t('Enter points earned and a positive maximum. For example, 18 / 20 = 90%.','请输入得分和正数满分，例如 18 / 20 = 90%。');
        const score=required(d.rows,weights,cats[d.category],d.max,d.target);
        el('output').textContent=t('Needed','所需得分')+' · '+(score==null?'—':score===Infinity?t('Impossible without extra credit','需要额外加分'):Math.ceil(score*100-1e-8)/100+' / '+d.max);
      }
      for(const key of ['extra','goal','history','policy']) {
        const node=el('[data-'+key+']');
        node.ontoggle=()=>{if(root.contains(node)) d[key]=node.open;};
      }
      el('[data-period]').onchange=e=>draw(+e.target.value);
      el('[data-reset]').onclick=()=>{session.drafts.delete(index);draw(index);};
      if(active) el('[data-assessment]').onchange=e=>{
        d.key=choices[+e.target.value].key;
        draw(index);
        el('[data-assessment]').focus();
      };
      el('[data-method]').onchange=e=>{d.weighted=!!e.target.selectedIndex;d.policy=true;draw(index);};
      el('[data-add]').onclick=()=>{
        if(!valid(d.max) || !d.max) return el('[data-field=max]').focus();
        d.key=Symbol();
        d.rows.unshift({key:d.key,future:true,title:d.name.trim()||t('Future assignment','未来作业'),category:cats[d.category],grade:null,max:d.max,include:true,changes:{}});
        d.name='';d.extra=false;
        draw(index);
        el('[data-field=grade-0]').focus();
      };
      root.oninput=({target:x})=>{
        if(x.hasAttribute('data-name')) d.name=x.value;
        if(x.hasAttribute('data-category')) {
          d.category=+x.value;
          root.querySelectorAll('[data-category]').forEach(sel=>sel.value=x.value);
        }
        if(x.dataset.include!=null) {
          const row=d.rows[x.dataset.include];
          row.changes.include=row.include=x.checked;
        }
        if(x.dataset.field) {
          const [key,i]=x.dataset.field.split('-'),value=number(x.value);
          if(key==='weight') d.weights.set(cats[i],value);
          else if(i==null) {
            d[key]=value;
            if(key==='max') root.querySelectorAll('[data-field=max]').forEach(f=>{if(f!==x) f.value=x.value;});
          } else {
            const row=d.rows[i];
            row.changes[key]=row[key]=value;
          }
        }
        calculate();
      };
      calculate();
    }
    draw(session.index<periods.length?session.index:0);
  }
  return {project,required,mount};
})();
