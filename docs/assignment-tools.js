// List criteria are transient until explicitly saved in this account's preferences.
const AssignmentTools = (() => {
  const labels = {
    auto:['Default order','默认顺序'], deadline:['Deadline','截止日期'], course:['Course','课程'],
    priority:['Priority','优先级'], difficulty:['Difficulty','难度'], workload:['Workload (minutes)','工作量（分钟）'],
    completion:['Completion','完成状态'], reverse:['Reverse','反向'], sort:['Sort','排序'],
    any:['Any','全部'], pinned:['Pinned only','仅置顶'], pin:['Pin','置顶'], unpin:['Unpin','取消置顶'],
    saved:['Saved filters','已存筛选'], save:['Save filter','保存筛选'], name:['Filter name','筛选名称'],
    remove:['Delete filter','删除筛选'], reset:['Clear filters','清除筛选'], select:['Select','选择'],
    visible:['Select visible','选择可见项'], clear:['Deselect','取消选择'], action:['Personal action','个人操作'],
    done:['Mark personally complete','标记个人完成'], todo:['Mark personally incomplete','标记个人未完成'],
    archive:['Archive','归档'], apply:['Apply','应用'], selected:['selected','项已选'],
    confirm:['Archive selected assignments?','归档所选作业？'], replace:['Replace this filter?','替换此筛选？'],
    unavailable:['Saved course unavailable. Refresh to retry.','课程不可用，请刷新重试。'],
    hint:['Pinned work comes first. Workload uses remaining minutes, then the estimate. Personal changes never submit work.',
      '置顶作业优先显示。工作量优先使用剩余分钟数，其次使用预计时间。个人操作不会提交作业。'],
  };
  const label = k => labels[k]?.[lang==='zh'?1:0] ?? t('w.'+k);
  const defaults = () => ({sort:'auto',reverse:false,pinned:false,priority:'',difficulty:''});
  let filters=defaults(), savedName='', busy=false;
  const selected=new Set();
  function reset() { filters=defaults(); selected.clear(); savedName=''; }
  function match(a) {
    return (!filters.pinned || a.pinned) && ['priority','difficulty'].every(k=>!filters[k] || (a[k]||'normal')===filters[k]);
  }
  function compare(x,y,soonest,options=filters) {
    const pin=Number(!!y.pinned)-Number(!!x.pinned);
    if(pin) return pin;
    const rank={high:0,normal:1,low:2};
    function value(a) {
      switch(options.sort) {
        case 'priority': case 'difficulty': return rank[a[options.sort]||'normal'];
        case 'course': return a.course.name;
        case 'completion': return Number(a.done);
        case 'workload': return a.remainingMinutes ?? a.estimatedMinutes;
        case 'deadline': return a.due;
        default: return soonest ? a.due : -(a.due || 0);
      }
    }
    const a=value(x), b=value(y);
    if(a==null || b==null) return Number(a==null)-Number(b==null);
    const order=typeof a==='string'?a.localeCompare(b,locale()):a-b;
    return order*(options.reverse?-1:1);
  }
  async function save(change) {
    if(busy || !data.snapshot) return;
    busy=true;
    try {
      await Workspace.write(change,data.snapshot.version);
      selected.clear();
      renderAssignments();
      showToast(t('w.saved'));
    } catch(e) { if(!leaving) showToast(t(e.code==='stale'?'w.stale':'w.failed')); }
    finally { busy=false; }
  }
  const patch=(ids,fields)=>save({op:'bulk',ids,fields});
  function card(a) {
    if(!data.snapshot) return '';
    return `<div class="q-actions">
      <label><input type="checkbox" data-pick="${esc(a.key)}" ${selected.has(a.key)?'checked':''} aria-label="${label('select')} ${esc(a.title)}"> ${label('select')}</label>
      <button class="chip" data-pin="${esc(a.key)}" aria-pressed="${!!a.pinned}">${a.pinned?'★ '+label('unpin'):'☆ '+label('pin')}</button>
      <small>${label('priority')} · ${label(a.priority||'normal')} · ${label('difficulty')} · ${label(a.difficulty||'normal')}${(a.remainingMinutes??a.estimatedMinutes)!=null?' · '+label('workload')+' '+(a.remainingMinutes??a.estimatedMinutes):''}</small>
    </div>`;
  }
  const option=(id,text,chosen)=>`<option value="${esc(id)}" ${id===chosen?'selected':''}>${esc(text)}</option>`;
  const select=(key,values)=>`<label>${label(key)} <select id="q-${key}" class="input">${values.map(k=>option(k,label(k||'any'),filters[key])).join('')}</select></label>`;
  const check=k=>`<label><input type="checkbox" id="q-${k}" ${filters[k]?'checked':''}> ${label(k)}</label>`;
  const button=k=>`<button class="chip" id="q-${k}">${label(k)}</button>`;
  function render(rows,box) {
    const root=$('assignment-tools'), saved=data.preferences.filters||[];
    const levels=['low','normal','high'];
    const visible=new Map(rows.map(a=>[a.key,a]));
    for(const id of selected) if(!visible.has(id)) selected.delete(id);
    root.innerHTML=`<div class="q-actions">
      ${select('sort',['auto','deadline','priority','course','difficulty','workload','completion'])}${check('reverse')}
      ${select('priority',['',...levels])}${select('difficulty',['',...levels])}${check('pinned')}${button('reset')}
      </div>${data.snapshot?`<div class="q-actions">
      <select class="input" id="q-saved" aria-label="${label('saved')}">${option('',label('saved'),savedName)}
        ${saved.map(f=>option(f.name,f.name,savedName)).join('')}</select>
      ${button('save')}${button('remove')}</div>
      <div class="q-actions">${button('visible')}${button('clear')}<span id="q-count" role="status"></span>
      <select class="input" id="q-action" aria-label="${label('action')}">
        ${['done','todo',...levels,'pin','unpin','archive'].map(k=>option(k,(levels.includes(k)?label('priority')+' · ':'')+label(k))).join('')}</select>
      ${button('apply')}</div><p class="hint">${label('hint')}</p>`:''}`;
    for(const k of Object.keys(filters)) $('q-'+k).onchange=e=>{
      filters[k]=e.target.type==='checkbox'?e.target.checked:e.target.value;
      renderAssignments();
      $('q-'+k).focus({preventScroll:true});
    };
    $('q-reset').onclick=()=>showTasks('all');
    if(!data.snapshot) return;
    $('q-saved').onchange=e=>{
      const found=saved.find(f=>f.name===e.target.value);
      if(!found) return showTasks('all');
      if(found.course!=='all' && !data.allCourses.some(c=>c.id===found.course)) {
        savedName=found.name;
        $('q-remove').disabled=false;
        return showToast(label('unavailable'));
      }
      const {name,query,status,course,day,...rest}=found;
      savedName=name; filters=rest; selected.clear();
      Object.assign(state,{statusFilter:status,courseFilter:course,day,search:query});
      $('assignment-search').value=query;
      renderAssignments();
    };
    const persist=list=>save({op:'save',kind:'preferences',id:'preferences',fields:{filters:list}});
    $('q-save').onclick=()=>{
      const name=prompt(label('name'),savedName)?.trim();
      if(!name || (saved.some(f=>f.name===name) && !confirm(label('replace')))) return;
      savedName=name;
      persist([...saved.filter(f=>f.name!==name),{name,query:state.search,status:state.statusFilter,
        day:state.day??null,course:state.courseFilter,...filters}]);
    };
    $('q-remove').disabled=!savedName;
    $('q-remove').onclick=()=>{
      if(!confirm(label('remove')+' · '+savedName+'?')) return;
      const list=saved.filter(f=>f.name!==savedName);
      savedName=''; persist(list);
    };
    function count() {
      $('q-count').textContent=selected.size+' '+label('selected');
      $('q-apply').disabled=!selected.size;
    }
    const picks=box.querySelectorAll('[data-pick]');
    for(const key of ['visible','clear']) $('q-'+key).onclick=()=>{
      selected.clear();
      picks.forEach(p=>{p.checked=key==='visible'; if(p.checked) selected.add(p.dataset.pick);});
      count();
    };
    box.querySelectorAll('.q-actions').forEach(el=>el.onclick=e=>e.stopPropagation());
    picks.forEach(p=>p.onchange=()=>{if(p.checked) selected.add(p.dataset.pick);else selected.delete(p.dataset.pick);count();});
    box.querySelectorAll('[data-pin]').forEach(b=>b.onclick=()=>patch([b.dataset.pin],{pinned:!visible.get(b.dataset.pin).pinned}));
    $('q-apply').onclick=()=>{
      const k=$('q-action').value;
      if(k==='archive' && !confirm(label('confirm'))) return;
      const update=levels.includes(k)?{priority:k}:k==='archive'?{archived:true}:
        ['pin','unpin'].includes(k)?{pinned:k==='pin'}:{completed:k==='done'};
      patch([...selected],update);
    };
    count();
  }
  return {match,compare,card,render,reset};
})();