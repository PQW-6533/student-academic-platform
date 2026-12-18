// Bilingual labels live beside the workspace controls. Use the existing locale switch.
for (const [key,[en,zh]] of Object.entries({
  newassignment:['+ Assignment','＋作业'], newcourse:['+ Course','＋课程'], newevent:['+ Event','＋日程'],
  assignment:['Assignment','作业'], course:['Course','课程'], event:['Event','日程'],
  task:['Personal task','个人任务'], exam:['Exam','考试'], project:['Project','项目'], study:['Study session','学习时段'],
  personal:['Personal','个人'], official:['Official','官方'], none:['Unassigned','未关联'],
  edit:['Edit','编辑'], customize:['Customize','自定义'], duplicate:['Duplicate','复制'],
  archive:['Archived','已归档'], archived:['Archive (hide from active lists)','归档（从当前列表隐藏）'],
  empty:['Nothing here yet','暂无内容'], reset:['Reset','重置'], restore:['Restore originals','还原全部'],
  delete:['Delete','删除'], cancel:['Cancel','取消'], save:['Save','保存'], saved:['Changes saved','更改已保存'],
  confirm:['Delete this personal record?','删除此个人记录？'], revert:['Remove all personal changes, including notes and subtasks?','清除所有个人更改，包括笔记和子任务？'],
  unavailable:['Personal data unavailable. Refresh before editing.','个人数据不可用，请刷新后再编辑。'],
  failed:['Could not save. Check the fields and try again.','无法保存，请检查输入后重试。'],
  linked:['Reassign linked work or events before deleting. Archiving keeps them visible.','删除前请更改相关作业或日程的关联。归档后仍可查看相关内容。'],
  stale:['Another device saved changes. Copy your edits and refresh before trying again.','其他设备已保存更改。请复制编辑内容并刷新后重试。'],
  range:['Check dates and times. End must follow start. Skip missing or repeated daylight saving hours.','请检查日期时间。结束时间应晚于开始时间，请避开夏令时跳过或重复的时段。'],
  conflict:['Deadlines differ','截止日期冲突'], localOnly:['Personal changes stay here. They do not submit work or change official records.','个人修改仅保存在此处，不会提交作业或更改官方记录。'],
  title:['Title','标题'], description:['Description','说明'], notes:['Personal notes','个人笔记'],
  courseKey:['Course','课程'], assignmentKey:['Linked assignment','关联作业'], type:['Type','类型'],
  dueAt:['Personal deadline','个人截止日期'], startAt:['Start','开始'], endAt:['End (exclusive)','结束（不含）'],
  pinned:['Pinned','已置顶'], priority:['Priority','优先级'], difficulty:['Difficulty','难度'], estimatedMinutes:['Estimated minutes','预计分钟数'],
  remainingMinutes:['Remaining minutes','剩余分钟数'], completed:['Personally complete','个人已完成'],
  subtasks:['Checklist','清单'], add:['+ Subtask','＋子任务'], remove:['Remove','移除'],
  color:['Color','颜色'], order:['Display order','显示顺序'], importance:['Importance','重要性'],
  target:['Target grade (%)','目标成绩 (%)'], estimate:['Personal estimate (%)','个人估计 (%)'],
  low:['Low','低'], normal:['Normal','中'], high:['High','高'],
  allDay:['All day','全天'], time:['Time','时间'], nextDay:['Move one day later','推迟一天'],
  missing:['Unavailable reference','关联不可用'], dateHint:['Leave time blank for a date-only deadline.','不指定时间即可仅设置日期。'],
  inherited:['Use course color','使用课程颜色'], newpreferences:['Calendar settings','日历设置'],
  timezone:['Display time zone','显示时区'], weekStart:['Start week on','每周起始日'], view:['Default view','默认视图'],
  month:['Month','月'], week:['Week','周'], day:['Day','日'], sunday:['Sunday','星期日'], monday:['Monday','星期一'],
})) {
  I18N.en['w.' + key] = en;
  I18N.zh['w.' + key] = zh;
}

const Workspace = (() => {
  const label = key => t('w.' + key);
  const date = v => v == null ? '—' : typeof v === 'string' ? v : fmtDue(v);
  const warning = a => a.conflict ? `<span class="ws-warning">⚠ ${label('conflict')} · ${label('official')} ${esc(date(a.original.dueAt))} · ${label('personal')} ${esc(date(a.dueAt))}</span>` : '';
  const grades = c => ['target','estimate'].filter(k=>c[k]!=null).map(k=>
    `<div class="hint">${label(k)} · ${esc(c[k])}</div>`).join('');
  const button = (key,id,style='btn-ghost') => `<button type="button" id="${id}" class="btn ${style}">${label(key)}</button>`;
  function details(row) {
    const a = row.kind === 'assignment';
    const original = row.original;
    return `<div class="ws-details">
      ${original ? `<div class="hint">${label('official')} · ${esc(original.title)} ${a ? ' · '+esc(original.course)+' · '+esc(date(original.dueAt)) : ''}</div>` : label('personal')}
      ${a ? warning(row) : grades(row)}
      ${a && row.startAt != null ? `<p>${label('startAt')} · ${esc(date(row.startAt))}</p>` : ''}
      ${(a ? ['priority','difficulty','estimatedMinutes','remainingMinutes'] : ['importance'])
        .filter(k=>row[k]!=null).map(k=>`<div class="hint">${label(k)} · ${esc(choices[k] ? label(row[k]) : row[k])}</div>`).join('')}
      ${a && row.completed ? `<span class="badge-soft badge-sage">✓ ${label('completed')}</span>` : ''}
      ${!a && row.description ? `<p>${esc(row.description)}</p>` : ''}
      ${row.notes ? `<p>${label('notes')} · ${esc(row.notes)}</p>` : ''}
      ${(row.subtasks||[]).map(s=>`<div>${s.done?'☑':'☐'} ${esc(s.title)}</div>`).join('')}
      ${data.snapshot ? `<div class="ws-actions">${button(row.manual?'edit':'customize',a?'ws-edit':'ws-edit-course')}
        ${a?button('duplicate','ws-copy'):''}</div>` : ''}
    </div>`;
  }

  function bind(row) {
    if (!data.snapshot) return;
    const version = data.snapshot.version;
    // The course page stays in the document behind an open assignment, so each has its own button ID.
    $(row.kind === 'assignment' ? 'ws-edit' : 'ws-edit-course').onclick = () => {
      if (version !== data.snapshot?.version) return showToast(label('stale'));
      edit(row.kind,row);
    };
    if (row.kind === 'assignment') $('ws-copy').onclick = () => edit(row.kind,row,true);
  }
  function message(error) {
    const code = error.code || error.message;
    return label(['stale','linked','range'].includes(code) ? code : 'failed');
  }
  async function write(change, version) {
    const result = await call('POST','/api/me/workspace',{...change,version});
    if (leaving || !data) return;
    if (!(data.snapshot?.version > result.version)) data = shape(data.raw,result);
    renderAll();
    return result.changed;
  }
  async function mark(a) {
    if (!data.snapshot) return showToast(label('unavailable'));
    const fields = data.snapshot.items.find(i=>i.id===a.key)?.fields || {};
    try {
      await write({op:'save',kind:a.kind,id:a.key,fields:{...fields,completed:!a.done}}, data.snapshot.version);
      showToast(t(a.done?'tog.undone':'tog.done'));
    } catch (error) { if (!leaving) showToast(message(error)); }
  }

  const fields = {
    course:['title','color','description','order','importance','target','estimate','notes','archived'],
    assignment:['title','courseKey','type','description','dueAt','startAt','priority','difficulty',
      'estimatedMinutes','remainingMinutes','completed','pinned','notes','subtasks','archived'],
    event:['title','courseKey','assignmentKey','type','description','allDay','startAt','endAt','color','completed'],
    preferences:['view','weekStart','timezone'],
  };
  const scale = ['normal','low','high'];
  const choices = { importance:scale, priority:scale, difficulty:scale, view:['month','week','day'] };
  const checks = ['archived','completed','pinned','allDay'];
  const numbers = ['order','target','estimate','estimatedMinutes','remainingMinutes'];
  const dates = ['startAt','endAt','dueAt'];
  const option = (v,name,selected) => `<option value="${esc(v)}" ${selected?'selected':''}>${esc(name)}</option>`;
  const taskLine = ({title='',done=false}) => `<div class="ws-line">
    <input type="checkbox" aria-label="${label('completed')}" ${done?'checked':''}>
    <input class="input" type="text" aria-label="${label('title')}" required value="${esc(title)}">
    <button type="button" class="chip" data-remove aria-label="${label('remove')}">×</button></div>`;

  function control(k,v,kind,tz) {
    const attrs = `id="ws-${k}" class="input"`;
    if (checks.includes(k)) return `<input type="checkbox" id="ws-${k}" ${v?'checked':''}>`;
    if (k==='subtasks') return `<div id="ws-subtasks">${(v || []).map(taskLine).join('')}</div>${button('add','ws-add')}`;
    if (k==='description'||k==='notes') return `<textarea ${attrs}>${esc(v)}</textarea>`;
    if (dates.includes(k)) {
      const dateValue = v == null ? '' : Academic.day(v,tz);
      const time = typeof v === 'number' ? Academic.wall(v,tz).slice(11) : '';
      return `<div class="ws-time">
        <input ${attrs} type="date" value="${dateValue}" ${kind==='event'?'required':''}>
        <input class="input" type="time" step="1" aria-label="${label(k)} · ${label('time')}" id="ws-${k}-time" value="${time}">
        ${k==='dueAt' ? button('nextDay','ws-later') : ''}</div>`;
    }
    if (k==='color') return `<input ${attrs} type="color" value="${esc(v || COLORS[0])}">
      ${kind==='event'?`<label><input id="ws-inherit" type="checkbox" ${v?'':'checked'}> ${label('inherited')}</label>`:''}`;
    if (numbers.includes(k)) return `<input ${attrs} type="number" value="${esc(v)}" step="${k==='order'?'1':'any'}"
      ${k==='order'?'':'min="0"'} ${['target','estimate'].includes(k)?'max="100"':''}>`;
    let options;
    if (k==='courseKey'||k==='assignmentKey') {
      const rows = k==='courseKey'?data.allCourses:data.allAssignments;
      options = [['',label('none')],...rows.map(r=>[r.key,(r.archived?'['+label('archive')+'] ':'')+(r.name || r.title)])];
      if (v && !rows.some(r=>r.key===v)) options.push([v,label('missing')]);
    } else if (k==='type') {
      const types = kind==='event'?['event','study','exam','project']:['assignment','task','exam','project'];
      options = types.map(type=>[type,label(type)]);
      if (v && !types.includes(v)) options.push([v,typeName(v)]);
    } else if (choices[k]) options = choices[k].map(x=>[x,label(x)]);
    else if (k==='weekStart') options = [[0,label('sunday')],[1,label('monday')]];
    else if (k==='timezone') options = [...new Set([Academic.schoolZone,'UTC',v,...Intl.supportedValuesOf('timeZone')])].map(z=>[z,z]);
    if (options) return `<select ${attrs}>${options.map(([id,name])=>option(id,name,id===v)).join('')}</select>`;
    return `<input ${attrs} required value="${esc(v)}">`;
  }

  function value(k,kind,tz) {
    const input = $('ws-'+k);
    if (k==='subtasks') return [...input.children].map(line=>({
      title:line.children[1].value.trim(),done:line.children[0].checked,
    }));
    if (checks.includes(k)) return input.checked;
    if (dates.includes(k)) {
      const time = $(input.id+'-time');
      if (time.value && !input.value) throw Error('range');
      if (kind==='event' && $('ws-allDay').checked) return input.value;
      return time.value ? Academic.fromWall(input.value+'T'+time.value,tz) : input.value || null;
    }
    if (k==='color' && kind==='event' && $('ws-inherit').checked) return null;
    if (k==='order' || k==='weekStart') return Number(input.value);
    if (numbers.includes(k)) return input.value==='' ? null : Number(input.value);
    return input.value.trim() || (k.endsWith('Key') ? null : '');
  }

  function edit(kind,row = {},copy = false) {
    if (!data?.snapshot) return;
    const version = data.snapshot.version;
    const dialog = $('editor');
    const id = copy ? null : row.key;
    const imported = id && row.original;
    const dirty = new Set(), resets = new Set();
    const tz = kind==='event' ? row.timezone || data.preferences.timezone || zone : zone;
    const initial = {...row};
    if (copy) Object.assign(initial,{completed:false,archived:false,
      subtasks:(row.subtasks || []).map(s=>({...s,done:false}))});
    function field(k) {
      const wide = dates.includes(k) || ['title','description','notes','subtasks','timezone'].includes(k);
      const reset = imported && Object.hasOwn(row.overrides,k);
      return `<div data-field="${k}" class="ws-field ${wide?'ws-wide':''}">
        <div><label for="ws-${k}">${label(k)}</label>
        ${reset?`<button type="button" class="chip" data-reset="${k}">${label('reset')}</button>`:''}</div>
        <div class="ws-control">${control(k,initial[k],kind,tz)}</div></div>`;
    }
    dialog.innerHTML = `<form id="ws-form">
      <div class="modal-head"><h2 id="edit-heading">${label(id && kind!=='preferences' ? (imported?'customize':'edit') : 'new'+kind)}</h2>
      ${button('cancel','ws-cancel')}</div>
      ${row.ical?`<p class="hint">${CalendarFiles.badge(row)} · ${t('ics.local')}</p>`:''}
      ${imported?`<p>${label('official')} · ${esc(row.original.title)} ${kind==='assignment' ? esc(date(row.original.dueAt)) : ''}</p>
        <p class="hint">${label('localOnly')}</p>${warning(row)}`:''}
      ${['assignment','event'].includes(kind)?`<p class="hint">${esc(tz)} · ${kind==='assignment'? label('dateHint'):label('endAt')}</p>`:''}
      <div class="ws-fields">${fields[kind].map(field).join('')}</div>
      <div class="ws-footer"><p role="alert" id="ws-error"></p>
        <div class="ws-actions">
          ${id && row.manual ? button('delete','ws-delete') : ''}
          ${imported && Object.keys(row.overrides).length ? button('restore','ws-restore') : ''}
          <button class="btn btn-primary" id="ws-save">${label('save')}</button>
        </div></div></form>`;
    const form = $('ws-form');
    let pending = false;
    dialog.oncancel = e => { if (pending) e.preventDefault(); };
    const touch = k => { dirty.add(k); resets.delete(k); };
    function adjustTime() {
      if (kind !== 'event') return;
      const all = $('ws-allDay').checked;
      for (const k of ['startAt','endAt']) {
        const input = $('ws-'+k+'-time');
        input.hidden = input.disabled = all;
        input.required = !all;
        if (!all && !input.value) input.value = k==='startAt'?'09:00':'10:00';
      }
    }
    adjustTime();
    form.oninput = e => {
      const k = e.target.closest('[data-field]')?.dataset.field;
      if (!k) return;
      touch(k);
      if (k==='color' && e.target.id==='ws-color' && kind==='event') $('ws-inherit').checked = false;
      if (k==='allDay') {
        if ($('ws-allDay').checked && $('ws-startAt').value && $('ws-endAt').value === $('ws-startAt').value)
          $('ws-endAt').value = Academic.advance($('ws-startAt').value,1);
        adjustTime();
        touch('startAt'); touch('endAt');
      }
    };
    form.onclick = e => {
      const b = e.target.closest('button');
      if (!b || pending) return;
      if (b.id==='ws-cancel') dialog.close();
      if (b.id==='ws-add') {
        $('ws-subtasks').insertAdjacentHTML('beforeend',taskLine({}));
        $('ws-subtasks').lastElementChild.children[1].focus();
        touch('subtasks');
      }
      if (b.hasAttribute('data-remove')) { b.parentElement.remove(); touch('subtasks'); }
      if (b.id==='ws-later') {
        const input = $('ws-dueAt');
        input.value = Academic.advance(input.value || Academic.day(now()),1);
        touch('dueAt');
      }
      const k = b.dataset.reset;
      if (k) {
        b.closest('[data-field]').querySelector('.ws-control').innerHTML = control(k,row.original[k],kind,tz);
        dirty.delete(k);
        resets.add(k);
      }
      if (b.id==='ws-delete' && confirm(label('confirm'))) submit('delete');
      if (b.id==='ws-restore' && confirm(label('revert'))) submit('reset');
    };
    async function submit(op) {
      if (pending) return;
      pending = true;
      $('ws-save').disabled = true;
      try {
        const change = {op,kind,id};
        if (op==='save' || op==='create') {
          const values = imported ? {...row.overrides} : {};
          for (const k of fields[kind]) {
            if (resets.has(k)) delete values[k];
            else if (imported && !dirty.has(k)) continue;
            else if (id && dates.includes(k) && !dirty.has(k) && row[k]!=null) values[k] = row[k];
            else values[k] = value(k,kind,tz);
          }
          if (kind==='event') values.timezone = tz;
          if (kind==='assignment' && values.startAt != null && (!imported || dirty.has('startAt') || dirty.has('dueAt'))) {
            const due = Object.hasOwn(values,'dueAt') ? values.dueAt : row.original?.dueAt;
            if (due!=null && (typeof values.startAt==='string' ? values.startAt > Academic.day(due) :
                values.startAt > Academic.cutoff(due))) throw Error('range');
          }
          change.fields = values;
        }
        await write(change,version);
        if (leaving) return;
        dialog.close();
        closeModal('modal-detail');
        if (kind==='assignment' && op==='create' && state.view==='assignments') showTasks('all');
        showToast(label('saved'));
      } catch (error) {
        if (!leaving) $('ws-error').textContent = message(error);
      } finally {
        pending = false;
        if (!leaving) $('ws-save').disabled = false;
      }
    }
    form.onsubmit = e => { e.preventDefault(); submit(id?'save':'create'); };
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
  }

  function archive(kind) {
    const items = (kind==='course'?data.allCourses:data.allAssignments).filter(row=>row.archived);
    const dialog = $('editor');
    dialog.innerHTML = `<div class="modal-head"><h2 id="edit-heading">${label('archive')}</h2>
      ${button('cancel','ws-cancel')}</div>
      ${items.map((row,i)=>`<button class="btn btn-ghost" data-restore="${i}">${esc(row.title)}</button>`).join('') || label('empty')}`;
    $('ws-cancel').onclick = () => dialog.close();
    dialog.querySelectorAll('[data-restore]').forEach(b => b.onclick = () => edit(kind,items[b.dataset.restore]));
    dialog.showModal();
  }
  function init() {
    for (const kind of ['course','assignment']) {
      $('new-'+kind).onclick = () => edit(kind);
      $('archive-'+kind).onclick = () => archive(kind);
      $('new-'+kind).disabled = $('archive-'+kind).disabled = true;
    }
  }
  function render() {
    $('workspace-warning').classList.toggle('hidden',!!data.snapshot);
    for (const kind of ['course','assignment']) $('new-'+kind).disabled = $('archive-'+kind).disabled = !data.snapshot;
  }
  return {write,init,render,mark,details,grades,bind,date,warning,edit};
})();
