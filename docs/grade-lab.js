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
  function mount(root, periods, language) {
    const t = (en,zh) => language==='zh' ? zh : en;
    const pct = v => Number.isFinite(v) ? v.toFixed(2)+'%' : '—';
    const drafts = new Map();
    function draw(index) {
      const p = periods[index] || {items:[],title:'—'};
      const other = t('Other','其他');
      if (!drafts.has(index)) {
        const rows = p.items.map(i=>({...i,category:i.category || other,grade:number(i.grade),max:number(i.max),include:i.status!=='Excused'}));
        const categories = [...new Set([...rows.map(r=>r.category),...(p.categories || []).map(c=>c.title)])];
        if (!categories.length) categories.push(other);
        drafts.set(index,{rows,categories,weighted:!!p.weights,weights:new Map(categories.map(c=>[c,p.weights?.get(c) ?? 1])),target:90,max:100,category:0});
      }
      const d = drafts.get(index);
      const field = (key,v,name) => '<input aria-label="'+escape(name)+'" data-field="'+key+'" type="number" min="0" step="any" value="'+(Number.isFinite(v)?v:'')+'">';
      const options = d.categories.map((c,i)=>'<option value="'+i+'" '+(i===d.category?'selected':'')+'>'+escape(c)+'</option>').join('');
      root.innerHTML = `<div class="grade-lab">
        <div><label>${t('Period','学期')} <select data-period>${periods.map((a,i)=>`<option value="${i}" ${i===index?'selected':''}>${escape(a.title)}</option>`).join('')}</select></label>
        <button type="button" class="chip" data-reset>${t('Reset scenario','重置方案')}</button></div>
        <p>${t('Local estimate only. Verify the grading policy. Blank scores, excused work and invalid totals are excluded. Empty categories are reweighted.','仅本地估算，请核实评分规则。空白成绩、豁免和无效满分不计，空类别权重重新分配。')}</p>
        <label>${t('Assume','假设')} <select data-method><option>${t('Total points','总分')}</option><option ${d.weighted?'selected':''}>${t('Relative category weights','类别相对权重')}</option></select></label>
        ${d.weighted?d.categories.map((c,i)=>`<label>${escape(c)} ${field('weight-'+i,d.weights.get(c),c)}</label>`).join(''):''}
        <strong aria-live="polite" data-result></strong>
        <div>${t('Target %','目标 %')} ${field('target',d.target,t('Target','目标'))}
        <select data-category aria-label="${t('Next category','下次类别')}">${options}</select>
        ${t('Points possible','满分')} ${field('max',d.max,t('Next maximum','下次满分'))}</div>
        <output aria-live="polite"></output>
        <div><input data-name maxlength="100" aria-label="${t('Future assignment','未来作业')}" placeholder="${t('Future assignment','未来作业')}">
        <button class="chip" type="button" data-add>${t('Add this assessment','添加此次测验')}</button></div>
        ${d.rows.map((r,i)=>`<div class="lab-row">
        <label><input type="checkbox" data-include="${i}" ${r.include?'checked':''} ${r.status==='Excused'?'disabled':''}> ${escape(r.title)} · ${escape(r.category)} ${r.status==='Excused'?t('(excused)','(豁免)'):''}</label>
        ${r.status==='Excused'?'':`<span>${field('grade-'+i,r.grade,r.title)} / ${field('max-'+i,r.max,r.title+' '+t('maximum','满分'))}</span>`}</div>`).join('')}
        </div>`;
      const el = s => root.querySelector(s);
      function calculate() {
        const weights = d.weighted ? d.weights : null;
        const score = required(d.rows,weights,d.categories[d.category],d.max,d.target);
        el('[data-result]').textContent = t('Official period','官方学期成绩')+' '+pct(number(p.grade))+' → '+t('Projected','预测')+' '+pct(project(d.rows,weights));
        el('output').textContent = t('Needed on next assessment','下次测验需要')+' · '+(score==null?'—':score===Infinity?t('Not possible without extra credit','需要额外加分'):Math.ceil(score*100-1e-8)/100+' / '+d.max);
      }
      el('[data-period]').onchange = e=>draw(+e.target.value);
      el('[data-reset]').onclick = ()=>{drafts.delete(index);draw(index);};
      el('[data-method]').onchange = e=>{d.weighted=!!e.target.selectedIndex;draw(index);};
      el('[data-category]').onchange = e=>{d.category=+e.target.value;calculate();};
      el('[data-add]').onclick = ()=>{
        if (!valid(d.max) || !d.max) return el('[data-field=max]').focus();
        d.rows.unshift({title:el('[data-name]').value.trim() || t('Future assignment','未来作业'),category:d.categories[d.category],grade:null,max:d.max,include:true});
        draw(index);
        el('[data-field=grade-0]').focus();
      };
      root.oninput = ({target:x})=>{
        if (x.dataset.include!=null) d.rows[+x.dataset.include].include=x.checked;
        if (x.dataset.field) {
          const [key,i]=x.dataset.field.split('-'), value=number(x.value);
          if (key==='weight') d.weights.set(d.categories[i],value);
          else if (i==null) d[key]=value;
          else d.rows[i][key]=value;
        }
        calculate();
      };
      calculate();
    }
    draw(0);
  }
  return {project,required,mount};
})();
