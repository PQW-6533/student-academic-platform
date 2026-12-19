// Shared public events stay separate from the private workspace and file snapshots.
const SchoolCalendars=(()=>{
  const labels={
    'troy-district':['Troy School District','特洛伊学区'],
    'troy-board':['Board of Education','教育委员会'],
    'troy-high':['Troy High School','特洛伊高中'],
    'troy-activities':['Troy High activities','特洛伊高中活动'],
    heading:['Public school calendars','学校公共日历'],
    empty:['No published events','暂无已发布活动'],
    incomplete:['Some entries may be missing. Check the official calendar.','部分日程可能缺失。请查看官方日历。'],
    unavailable:['Calendar unavailable','日历暂不可用'],
    cached:['Refresh failed or overdue · cached entries','更新失败或过期 · 显示缓存日程'],
    loading:['Checking school calendars…','正在检查学校日历…'],
    range:['Event dates','活动日期'], updated:['Last synced','上次同步'],
    hint:['Read-only · Every six hours · Check district messages for emergency changes.','只读 · 每六小时更新 · 紧急变更请查阅学区通知。'],
    source:['Official calendar','官方日历'], event:['School event','学校活动'],
    closure:['No school','停课'], holiday:['Holiday','节日'], break:['School break','学校假期'],
    grading:['Grading period','评分周期'], half:['Half day','半天课'],
    tentative:['Tentative','暂定'], local:['School time','学校当地时间'],
    repeat:['Recurring · only the series start and explicit exceptions are shown','重复活动 · 仅显示系列起始日和明确的例外日程'],
  };
  const label=key=>labels[key]?.[lang==='zh'?1:0] || key;
  let feeds=[],loaded=false,failed=false,loading=false,saving=false,next=0,timer;
  function enabled() {
    return data.preferences.publicSources ?? feeds.filter(f=>f.enabled).map(f=>f.id);
  }
  async function reload(force=false) {
    if (loading || leaving || !data || state.view!=='calendar' || (!force && Date.now()<next)) return;
    loading=true;
    try {
      const result=await call('GET','/api/public/calendar');
      if (!Array.isArray(result.feeds) || !result.feeds.length) throw Error();
      feeds=result.feeds;
      failed=false;
    } catch { failed=true; }
    finally {
      loaded=true;
      loading=false;
      const delay=failed || feeds.some(f=>!f.checkedAt)?60000:15*60000;
      next=Date.now()+delay;
      clearTimeout(timer);
      timer=setTimeout(()=>reload(),delay+10);
      if (!leaving && data && state.view==='calendar') PlannerCalendar.render();
    }
  }
  const stamp=feed=>feed.syncedAt?label('updated')+' '+new Date(feed.syncedAt).toLocaleString(locale()):label('unavailable');
  function summary(feed) {
    const state=failed || feed.stale ? (feed.syncedAt?label('cached'):label('unavailable')):
      !feed.events.length ? label('empty') : feed.partial ? label('repeat'):'';
    const dates=feed.range?label('range')+' '+feed.range.first+' – '+feed.range.last:'';
    return [state,dates,feed.syncedAt?stamp(feed):''].filter(Boolean).join(' · ');
  }
  function render() {
    reload();
    const root=$('public-calendars');
    const active=enabled();
    const incomplete=failed || feeds.some(f=>active.includes(f.id) && (f.stale || f.partial));
    root.innerHTML=`<fieldset><legend>${label('heading')}</legend>
      <div class="sources">${feeds.map(f=>`<label><input type="checkbox" data-school="${esc(f.id)}"
        ${active.includes(f.id)?'checked':''} ${!data.snapshot || saving?'disabled':''}>
        <span>${esc(label(f.id))}<small>${esc(summary(f))}</small></span></label>`).join('')}</div>
      <p class="hint">${label('hint')}</p>
      <p class="hint"><a target="_blank" rel="noopener noreferrer" href="${SCHOOL_DAYS_SOURCE}">${esc(SchoolDays.source())}</a></p>
      <p role="status">${!loaded?label('loading'):incomplete?label('incomplete'):''}</p>
    </fieldset>`;
    const boxes=[...root.querySelectorAll('[data-school]')];
    boxes.forEach(box=>box.onchange=async()=>{
      if(saving || !data.snapshot) return;
      saving=true;
      const publicSources=boxes.filter(b=>b.checked).map(b=>b.dataset.school);
      boxes.forEach(b=>b.disabled=true);
      try {
        await Workspace.write({op:'save',kind:'preferences',id:'preferences',fields:{publicSources}},data.snapshot.version);
      } catch(e) { if(!leaving) showToast(t(e.code==='stale'?'w.stale':'w.failed')); }
      finally {
        saving=false;
        if (!leaving && data && state.view==='calendar') {
          render();
          root.querySelector(`[data-school="${box.dataset.school}"]`)?.focus({preventScroll:true});
        }
      }
    });
    return active;
  }
  function detail(event) {
    const parts=event.publicSources.map(label);
    if (event.original.status==='TENTATIVE') parts.push(label('tentative'));
    parts.push(label(event.category));
    if (event.grading && event.category!=='grading') parts.push(label('grading'));
    return parts.join(' · ');
  }
  function show(event) {
    const dialog=$('public-detail');
    const {first,last}=Academic.span(event,Academic.schoolZone);
    const stamp=v=>Academic.wall(v,Academic.schoolZone).replace('T',' ');
    const when=event.allDay?[first,first===last?null:last]:[stamp(event.startAt),event.point?null:stamp(event.endAt)];
    dialog.innerHTML=`<div class="modal-head"><h2 id="public-heading">${esc(event.title)}</h2>
      <button class="chip" id="school-close">${t('w.cancel')}</button></div>
      <p>${esc(detail(event))}</p>
      <p>${esc(when.filter(Boolean).join(' – '))} · ${event.allDay?t('w.allDay'):label('local')+' (America/Detroit)'}</p>
      <p>${esc(event.description)}</p>
      ${event.publicSources.map(id=>{
        const feed=feeds.find(f=>f.id===id);
        return `<p><a target="_blank" rel="noopener noreferrer" href="${esc(feed.page)}">${label('source')} · ${esc(label(id))}</a><br>${esc(summary(feed))}</p>`;
      }).join('')}<p class="hint">${label('hint')}</p>`;
    $('school-close').onclick=()=>dialog.close();
    dialog.showModal();
  }
  /** The no-school / half-day label of a date. It follows the district calendar's checkbox and the source filter. */
  function day(date,source='') {
    const chosen=data.preferences.publicSources;
    if ((chosen && !chosen.includes('troy-district')) || (source && source!=='troy-district')) return null;
    return SchoolDays.day(date,failed?null:feeds.find(f=>f.id==='troy-district'));
  }
  return {day,label,render,reload,show,detail,entries:source=>Academic.publicEntries(feeds,enabled(),source)};
})();
