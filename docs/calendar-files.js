for (const [key,[en,zh]] of Object.entries({
  import:['Import .ics','导入 .ics'], export:['Export .ics','导出 .ics'],
  snapshot:['File snapshot','文件快照'], recurring:['Recurring','重复日程'], cancelled:['Cancelled','已取消'],
  local:['Local copy only. Changes do not sync to other calendars.','仅为本地副本。更改不会同步到其他日历。'],
  series:['Series show their start and explicit exceptions. Rules are preserved, not expanded. Date filters select whole entries.',
    '仅显示系列起始日和明确的例外日程。保留重复规则，不展开重复日程。日期筛选会选中完整条目。'],
  file:['UTF-8 .ics file · up to 512 KiB and 200 events','UTF-8 .ics 文件 · 最多 512 KiB 和 200 个日程'],
  zone:['Default time zone if the file has none ·','未指定时区的时间使用'], duplicate:['Already included','已包含'],
  all:['Select all','全选'], clear:['Clear selection','取消选择'], selected:['selected','项已选'],
  error:['Check the file, dates, time zones and selection. Limit 200 events and 512 KiB per file.',
    '请检查文件、日期、时区和所选条目。每个文件最多 200 个日程和 512 KiB。'],
  from:['From','开始日期'], to:['Through','结束日期'], kind:['Entries','条目'],
  any:['All entries','全部条目'], events:['Events','日程'], personal:['Personal deadlines','个人截止日期'],
  official:['Official deadlines','官方截止日期'], descriptions:['Include descriptions','包含描述'],
  notes:['Include personal assignment notes','包含个人作业笔记'], private:['Hide titles and replace imported IDs','隐藏标题并替换导入的标识符'],
  busy:['Busy','忙碌'], privacy:['Imported IDs may contain email addresses. Hide titles to anonymize IDs and omit all details.',
    '导入的标识符可能包含电子邮件地址。隐藏标题还会匿名化标识符并省略详细内容。'],
  loading:['Reading file…','正在读取文件…'], empty:['No matching entries','没有符合条件的条目'],
})) {
  I18N.en['ics.'+key]=en;
  I18N.zh['ics.'+key]=zh;
}

const CalendarFiles=(()=>{
  const label=k=>t('ics.'+k);
  const request=body=>call('POST','/api/me/calendar',body);
  const badge=e=>[label('snapshot'),e.recurrence || e.exceptions?.length ? label('recurring'):'',
    e.ical.extra.some(p=>p[0]==='status' && p[3]==='CANCELLED')?label('cancelled'):''].filter(Boolean).join(' · ');
  const option=(key,title)=>`<option value="${esc(key)}">${esc(title)}</option>`;
  const check=k=>`<label><input id="ics-${k}" type="checkbox"> ${label(k)}</label>`;
  const category=e=>e.kind==='deadline' ? e.official?'official':'personal' : 'events';
  function open(mode,events,course,tz) {
    const importing=mode==='import', dialog=$('calendar-files');
    const courses=new Map(data.allCourses.map(c=>[c.key,c.name]));
    const assignments=new Map(data.assignments.map(a=>[a.key,a]));
    const tools=importing ? `<label>${label('file')}
      <input class="input" id="ics-file" type="file" accept=".ics,text/calendar"></label>
      <p class="hint">${label('local')} ${label('zone')} ${esc(tz)}</p>` :
      `<div class="ws-actions">
       <label>${t('w.course')} <select class="input" id="ics-course">${option('',t('as.allCourses'))}
         ${[...courses].map(([key,name])=>option(key,name)).join('')}</select></label>
       <label>${label('kind')} <select class="input" id="ics-kind">
         ${['any','events','official','personal'].map(k=>option(k,label(k))).join('')}</select></label>
       ${['from','to'].map(k=>`<label>${label(k)} <input class="input" id="ics-${k}" type="date"></label>`).join('')}
       ${esc(tz)}</div><div class="ws-actions">${check('descriptions')}${check('notes')}${check('private')}</div>
       <p class="hint">${label('privacy')}</p>
       ${data.coverage.assignments && data.coverage.deadlines?'':`<p>${t('cal.partial')}</p>`}`;
    dialog.innerHTML=`<div class="modal-head"><h2 id="ics-heading">${label(mode)}</h2>
      <button class="chip" id="ics-cancel">${t('w.cancel')}</button></div>
      ${tools}<p class="hint">${label('series')}</p>
      <div class="ws-actions"><button class="chip" id="ics-all">${label('all')}</button>
      <button class="chip" id="ics-clear">${label('clear')}</button>
      <span id="ics-count" role="status"></span></div>
      <div id="ics-list"></div><p role="alert" id="ics-error"></p>
      <button class="btn btn-primary" id="ics-go" disabled>${label(mode)}</button>`;
    const go=$('ics-go'), list=$('ics-list'), error=$('ics-error'), count=$('ics-count');
    const chosen=new Set();
    let visible=[],source,version=data.snapshot.version,busy=false;
    const deadlines=events.filter(e=>e.kind==='deadline').slice(0,1000).map(e=>e.id);
    const selection=new Map();
    function refresh() {
      count.textContent=chosen.size+' '+label('selected');
      go.disabled=busy || !chosen.size || chosen.size>200;
    }
    function draw(rows) {
      visible=rows;
      chosen.clear();
      list.innerHTML=rows.map((e,i)=>{
        const local=v=>e.allDay?v:Academic.wall(v,importing?e.timezone:tz).replace('T',' ');
        const when=[local(e.startAt),e.endAt!=null && e.endAt!==e.startAt?' – '+local(e.endAt):'',
          ' ',e.allDay?t('w.allDay'):importing?e.timezone:tz].join('');
        const info=importing?[e.recurring?label('recurring'):'',e.cancelled?label('cancelled'):'',e.duplicate?label('duplicate'):'']:
          [courses.get(e.courseKey),e.ical?badge(e):label(category(e))];
        if (!importing && (selection.get(e.id) ?? rows.length<=200)) chosen.add(i);
        return `<label><input type="checkbox" value="${i}" ${e.duplicate?'disabled':''} ${chosen.has(i)?'checked':''}>
          <span><strong>${esc(e.title)}</strong><small>${esc(when)}</small><small>${esc(info.filter(Boolean).join(' · '))}</small>
          ${importing?`<small>${esc(e.description)}</small>`:''}</span></label>`;
      }).join('') || (importing?'':label('empty'));
      refresh();
    }
    list.onchange=e=>{
      const i=Number(e.target.value);
      if (!importing) selection.set(visible[i].id,e.target.checked);
      if (e.target.checked) chosen.add(i); else chosen.delete(i);
      refresh();
    };
    for(const id of ['all','clear']) $('ics-'+id).onclick=()=>{
      chosen.clear();
      list.querySelectorAll('input:enabled').forEach(b=>{
        b.checked=id==='all';
        if(!importing) selection.set(visible[b.value].id,b.checked);
        if(b.checked) chosen.add(Number(b.value));
      });
      refresh();
    };
    if(importing) {
      const input=$('ics-file');
      input.onchange=async()=>{
        draw([]);
        error.textContent='';
        const file=input.files[0];
        if(!file) return;
        input.disabled=true;
        count.textContent=label('loading');
        try {
          if(file.size>524288) throw Error();
          source=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
          const result=await request({action:'preview',source,timezone:tz,deadlines});
          version=result.version;
          draw(result.events);
        } catch { error.textContent=label('error'); refresh(); }
        finally { input.disabled=false; }
      };
    } else {
      $('ics-course').value=course;
      $('ics-private').onchange=e=>{
        for(const key of ['notes','descriptions']) {
          const b=$('ics-'+key);
          b.disabled=e.target.checked;
          if(b.disabled) b.checked=false;
        }
      };
      function filter() {
        const [key,kind,from,to]=['course','kind','from','to'].map(k=>$('ics-'+k).value);
        const invalid=from && to && from>to;
        error.textContent=invalid?label('error'):'';
        draw(invalid?[]:events.filter(e=>{
          const {first,last}=Academic.span(e,tz);
          return (!key || e.courseKey===key) && (kind==='any'||category(e)===kind) &&
            (!from || last>=from) && (!to || first<=to);
        }));
      }
      for (const key of ['course','kind','from','to']) $('ics-'+key).onchange=filter;
      filter();
    }
    $('ics-cancel').onclick=()=>dialog.close();
    dialog.onclose=()=>dialog.replaceChildren();
    go.onclick=async()=>{
      if (busy) return;
      busy=true;
      refresh();
      try {
        if(importing) {
          const result=await request({action:'import',deadlines,selected:[...chosen],version,source,timezone:tz});
          if(leaving || !data) return;
          if(!(data.snapshot?.version>result.version)) data=shape(data.raw,result);
          renderAll();
          showToast(t('w.saved')+' · '+result.changed);
        } else {
          const mask=$('ics-private').checked;
          const rows=[...chosen].map(i=>{
            const {id,kind,official,title,description,startAt,endAt,allDay,timezone,assignmentKey}=visible[i];
            const details=[$('ics-descriptions').checked && description,
              $('ics-notes').checked && assignments.get(assignmentKey)?.notes].filter(Boolean).join('\n\n');
            return {id,kind,official,startAt,endAt,allDay,timezone,title:mask?label('busy'):title,description:mask?'':details};
          });
          const {ics}=await request({action:'export',events:rows,mask,version,language:lang});
          if(leaving || !dialog.open || !go.isConnected) return;
          const link=document.createElement('a');
          link.href=URL.createObjectURL(new Blob([ics],{type:'text/calendar;charset=utf-8'}));
          link.download='academic.ics';
          link.click();
          setTimeout(()=>URL.revokeObjectURL(link.href),30000);
        }
        if(go.isConnected) dialog.close();
      } catch(e) { error.textContent=e.code==='stale'?t('w.stale'):label('error'); }
      finally { busy=false; refresh(); }
    };
    dialog.showModal();
  }
  function bind(events,course,tz) {
    for (const mode of ['import','export']) {
      $('ics-'+mode).disabled=!data.snapshot;
      $('ics-'+mode).onclick=()=>open(mode,events,course,tz);
    }
  }
  return {bind,badge};
})();
