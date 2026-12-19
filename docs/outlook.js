// The student's Outlook calendar, shown next to everything else and never changed or stored here.
for (const [key,[en,zh]] of Object.entries({
  title:['Outlook calendar','Outlook 日历'], show:['Show my Outlook events','显示我的 Outlook 日程'],
  hint:['Read-only. Events come straight from Outlook each time and are not saved on this site. Only your main Outlook calendar is shown.',
    '只读。日程每次直接从 Outlook 读取，不会保存在本站。仅显示你的主日历。'],
  connectHint:['Connect Microsoft to see your Outlook events here.','连接 Microsoft 后即可在这里查看 Outlook 日程。'],
  sample:['Sample data','示例数据'], loading:['Loading Outlook…','正在加载 Outlook…'],
  partial:['Some Outlook events may be missing.','部分 Outlook 日程可能缺失。'],
  failed:['Outlook events could not be loaded. Refresh to try again.','Outlook 日程加载失败。请刷新重试。'],
  denied:['Your school has not allowed this app to read Outlook calendars yet.','学校尚未允许本应用读取 Outlook 日历。'],
  tentative:['Tentative','暂定'], free:['Free','空闲'], oof:['Out of office','外出'], repeats:['Repeats','重复'],
  open:['Open in Outlook','在 Outlook 中打开'],
})) {
  I18N.en['ol.'+key]=en;
  I18N.zh['ol.'+key]=zh;
}

const OutlookCalendar=(()=>{
  let windows=[],pending=null,owner=null,range=null; // windows: {from,to,events,partial,error,at}
  const shown=()=>localStorage.getItem('sap_outlook')!=='off';
  const available=()=>ms.enabled && ms.calendar;
  function invalidate() {
    owner=pending=range=null;
    windows=[];
    const dialog=$('public-detail');
    if (dialog?.querySelector?.('[data-outlook-detail]')) {
      dialog.close();
      dialog.replaceChildren();
    }
    $('outlook-calendar')?.replaceChildren();
    $('calendar-body')?.replaceChildren();
  }
  function sync() {
    const key=!leaving && available() && ms.connected && ms.account?.id
      ? JSON.stringify([ms.connectionId,ms.account.id]) : null;
    if (key!==owner) {
      invalidate();
      owner=key;
    }
    return owner;
  }
  const active=()=>!!sync() && shown();
  const redraw=()=>{ if (!leaving && data && state.view==='calendar') PlannerCalendar.render(); };
  const covering=(first,last)=>windows.find(w=>w.from<=first && last<=w.to);
  const fresh=w=>Date.now()-w.at<(w.error?60000:5*60000);
  async function ensure(first,last) {
    const have=covering(first,last);
    if (pending || (have && fresh(have))) return;
    const from=Academic.advance(first,-7), to=Academic.advance(last,7);
    const request=pending={owner};
    const current=()=>sync()===request.owner && pending===request;
    let next;
    try {
      const r=await call('GET','/api/me/ms/calendar?'+new URLSearchParams({from,to}));
      if (!current()) return;
      if (r.connectionId!==ms.connectionId) return resetMsAndReload();
      if (!Array.isArray(r.events)) throw Error();
      next={from,to,events:r.events,partial:r.partial,error:null,at:Date.now()};
    } catch (e) {
      if (!current()) return;
      if (e.code==='ms_signed_out') return clearMs();
      // Never extend a cached window's coverage after a failed refresh.
      next={from:have?.from ?? from,to:have?.to ?? to,events:have?.events || [],
        partial:true,error:e.status===403?'denied':'failed',at:Date.now()};
    } finally {
      if (pending===request) pending=null;
    }
    windows=[next,...windows.filter(w=>w!==have)].slice(0,6);
    redraw();
  }
  /** Draw the Outlook box and load what these days need. */
  function render(first,last) {
    sync();
    range=[first,last];
    const root=$('outlook-calendar');
    root.hidden=!available();
    if (!available()) return;
    if (active()) ensure(first,last);
    const now=active()?covering(first,last):null;
    const status=!active()?'':!now?t('ol.loading'):now.error?t('ol.'+now.error):now.partial?t('ol.partial'):'';
    root.innerHTML=`<fieldset><legend>${t('ol.title')} ${ms.mock?`<span class="badge-soft badge-amber">${t('ol.sample')}</span>`:''}</legend>
      ${ms.connected?`<label><input type="checkbox" id="ol-show" ${shown()?'checked':''}> <span>${t('ol.show')}<small>${esc(ms.account?.name || '')}</small></span></label>`
        :`<p>${t('ol.connectHint')}</p><button type="button" class="btn btn-ghost" id="ol-connect">${t('ms.connect')}</button>`}
      ${ms.connected?`<p class="hint">${t('ol.hint')}</p>`:''}
      <p role="status">${status}</p></fieldset>`;
    if ($('ol-connect')) $('ol-connect').onclick=msConnect;
    if ($('ol-show')) $('ol-show').onchange=e=>{
      localStorage.setItem('sap_outlook',e.target.checked?'on':'off');
      redraw();
      $('ol-show')?.focus({preventScroll:true});
    };
  }
  const detail=e=>['Outlook',e.location,['tentative','free','oof'].includes(e.showAs)?t('ol.'+e.showAs):''].filter(Boolean).join(' · ');
  function show(e) {
    if (!active() || !range) return;
    e=covering(...range)?.events.find(row=>row.id===e.id);
    if (!e) return;
    const dialog=$('public-detail');
    const tz=data.preferences.timezone || zone;
    const {first,last}=Academic.span(e,tz);
    const stamp=v=>Academic.wall(v,tz).slice(0,16).replace('T',' ');
    const when=e.allDay?[first,first===last?null:last]:[stamp(e.startAt),e.point?null:stamp(e.endAt)];
    dialog.innerHTML=`<div class="modal-head" data-outlook-detail><h2 id="public-heading">${esc(e.title)}</h2>
      <button class="chip" id="school-close">${t('w.cancel')}</button></div>
      <p>${esc(detail(e))}${e.repeats?' · '+t('ol.repeats'):''}${ms.mock?' · '+t('ol.sample'):''}</p>
      <p>${esc(when.filter(Boolean).join(' – '))} · ${e.allDay?t('w.allDay'):esc(tz)}</p>
      ${safeUrl(e.url) && !ms.mock?`<p><a target="_blank" rel="noopener noreferrer" href="${esc(safeUrl(e.url))}">${t('ol.open')}</a></p>`:''}`;
    $('school-close').onclick=()=>dialog.close();
    dialog.showModal();
  }
  return {invalidate,sync,render,detail,show,active,
    entries:()=>active() && range?covering(...range)?.events || []:[],
    refresh:()=>{ for (const w of windows) w.at=0; }};
})();
