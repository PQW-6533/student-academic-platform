// Pure shared model. No network, DOM, token or local storage access.
const Academic = (() => {
  const schoolZone = 'America/Detroit';
  const formats = new Map();
  function wall(ms, zone = schoolZone) {
    if (!formats.has(zone)) formats.set(zone, new Intl.DateTimeFormat('sv-SE', {
      timeZone:zone, year:'numeric', month:'2-digit', day:'2-digit',
      hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23',
    }));
    return formats.get(zone).format(ms).replace(' ', 'T').padStart(19,'0');
  }
  const day = (v, zone) => typeof v === 'string' ? v : wall(v,zone).slice(0,10);
  const advance = (date, n) => new Date(Date.parse(date) + n * 86400000).toISOString().slice(0,10);
  const validDay = s => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) &&
    Number.isFinite(Date.parse(s)) && advance(s,0) === s;
  const instant = v => Number.isSafeInteger(v) && Number.isFinite(new Date(v).getTime());

  // Sample offsets on either side of any DST transition, then round trip.
  function fromWall(value, zone = schoolZone, repeated = 'reject') {
    const iso = value.length === 16 ? value + ':00' : value;
    const base = Date.parse(iso + 'Z');
    if (!Number.isFinite(base) || new Date(base).toISOString().slice(0,19) !== iso) throw Error('range');
    const offsets = new Set([-36,0,36].map(h => {
      const time = base + h * 3600000;
      return time - Date.parse(wall(time,zone) + 'Z');
    }));
    const matches = [...offsets].map(o => base + o).filter(t => wall(t,zone) === iso);
    if (matches.length && repeated === 'first') return Math.min(...matches);
    if (matches.length !== 1) throw Error('range');
    return matches[0];
  }
  // Only for ordering and overdue comparisons. Never display a fabricated deadline time.
  const cutoff = v => typeof v === 'string' ? fromWall(v + 'T23:59:59') + 999 : v;
  const present = v => typeof v === 'string' && v.trim() !== '';
  function reference(provider, account, kind, externalId, parent = '') {
    if (![provider,account,kind,externalId].every(present) || typeof parent !== 'string') throw Error('identity');
    return {provider,account,externalId,parent,key:'ext:' + JSON.stringify([provider,account,kind,parent,externalId])};
  }
  const personal = Object.freeze({ edit:true, writeExternal:false });
  const readOnly = Object.freeze({ edit:false, writeExternal:false });
  // This is the only translation from the existing section-based summary.
  // Other providers can call project() with their own scoped reference and values.
  function merge(raw, snapshot) {
    const ref = (kind,id,parent = '') => reference(raw.provider,String(raw.user.uid),kind,String(id),String(parent));
    const sync = {at:raw.fetchedAt,complete:raw.sync?.complete === true};
    const records = [
      ...raw.courses.map(c => ({kind:'course',ref:ref('course',c.id),sync,original:{...c}})),
      ...raw.assignments.map(a => ({
        kind:'assignment',ref:ref('assignment',a.id,a.sectionId),sync,
        original:{...a,courseKey:ref('course',a.sectionId).key,dueAt:a.dueDay ?? a.dueAt},
      })),
    ];
    return project(records,snapshot);
  }

  function project(records, snapshot) {
    const items = snapshot?.items || [];
    const personalByKey = new Map(items.map(i => [i.id,i]));
    function imported({kind,ref,sync,original}) {
      const record = personalByKey.get(ref.key);
      const overrides = record?.fields || {};
      return {...original, ...overrides, ...ref, original, overrides, kind, manual:false,
        modified:record?.modified ?? null, sync, capabilities:{...readOnly,customize:true}};
    }
    const manual = kind => items.filter(i => i.kind === kind && i.id.startsWith('local:')).map(i => ({
      ...i.fields, kind, key:i.id, id:i.id, provider:'personal', manual:true, modified:i.modified,
      account:null, externalId:null, original:null, overrides:{}, sync:{local:true}, capabilities:personal,
      ...(i.fields.ical ? {provider:'ical',externalId:i.fields.ical.uid,occurrence:i.fields.ical.occurrence,
        sync:{snapshot:true,at:i.fields.ical.importedAt},
        recurrence:i.fields.ical.extra.find(p=>p[0]==='rrule')?.[3] ?? null,
        exceptions:i.fields.ical.extra.filter(p=>['exdate','rdate','recurrence-id'].includes(p[0]))} : {}),
    }));
    const rows = kind => [...records.filter(r=>r.kind===kind).map(imported),...manual(kind)];
    const courses = rows('course');
    const assignments = rows('assignment');
    for (const a of assignments) {
      a.conflict = Object.hasOwn(a.overrides,'dueAt') && a.dueAt !== a.original.dueAt;
    }
    return {courses,assignments,events:manual('event'),preferences:personalByKey.get('preferences')?.fields || {}};
  }

  function normalize(event) {
    const {startAt,endAt,timezone,allDay} = event;
    const deadline = event.kind === 'deadline';
    const isTime = allDay ? validDay : instant;
    if (!present(event.provider) || !present(event.title) || !present(event.id) || !present(timezone) || typeof allDay !== 'boolean' ||
        !isTime(startAt) || (deadline ? endAt != null : !isTime(endAt) || endAt < startAt || (endAt === startAt && (allDay || (!event.ical && !event.point))))) throw Error('range');
    wall(0,timezone);
    return {description:'', courseKey:null, assignmentKey:null, color:null, completed:null,
      recurrence:null, exceptions:[], capabilities:readOnly, modified:null, sync:{}, ...event,
      dateOnly:allDay, endAt:deadline ? null : endAt};
  }

  // Adapters send normalized changes in cursor order. A recurring instance is
  // keyed by original occurrence identity even when moved. Keep tombstones out of the UI.
  function applyChanges(previous,changes) {
    const byId = new Map(previous.map(e => [e.id,e]));
    for (const change of changes) {
      const {provider,account,externalId,occurrence = ''} = change;
      const {key:id} = reference(provider,account,'event',externalId,occurrence);
      if (change.deleted) byId.delete(id);
      else {
        if (!change.original || !change.sync) throw Error('metadata');
        byId.set(id,normalize({...change,kind:'event',id,capabilities:readOnly}));
      }
    }
    return [...byId.values()];
  }
  function calendar(model, external = []) {
    const courses = new Map(model.courses.map(c => [c.key,c]));
    const events = [...model.events,...external].map(e => normalize({
      ...e, color:e.color || courses.get(e.courseKey)?.color || null,
    }));
    for (const a of model.assignments) {
      if (a.archived) continue;
      function deadline(value, official) {
        if (value == null) return;
        events.push(normalize({
          id:JSON.stringify(['deadline',a.key,official]), kind:'deadline', type:a.type,
          provider:a.provider, account:a.account, externalId:a.externalId, sync:a.sync,
          modified:a.modified, title:present(a.title) ? a.title : '—', description:a.description || '',
          startAt:value, endAt:null, timezone:schoolZone, allDay:typeof value === 'string',
          courseKey:a.courseKey, assignmentKey:a.key, color:courses.get(a.courseKey)?.color,
          completed:a.done ?? a.completed ?? null, verified:a.submission === 'confirmed',
          official, conflict:a.conflict, capabilities:a.capabilities,
          original:a.original, overrides:a.overrides,
        }));
      }
      deadline(a.dueAt,!a.manual && !a.conflict);
      if (a.conflict) deadline(a.original.dueAt,true);
    }
    return events;
  }
  function span(event,zone) {
    const first = day(event.startAt,zone);
    const last = event.endAt == null || event.endAt === event.startAt ? first : event.allDay ? advance(event.endAt,-1) : day(event.endAt-1,zone);
    return {first,last};
  }

  // This family of public feeds republishes entries with the same iCalendar UID.
  // Group only public events. Schoology deadlines and local files keep their own identities.
  function publicEntries(feeds,enabled,filter='') {
    const grouped=new Map();
    for (const feed of feeds) for (const event of feed.events) {
      const key=JSON.stringify([event.externalId,event.occurrence]);
      if (!grouped.has(key)) grouped.set(key,[]);
      grouped.get(key).push({event,feed});
    }
    const entries=[];
    for (const rows of grouped.values()) {
      // The district calendar also publishes board meetings. Their visibility
      // follows the board switch, including when its own feed is unavailable.
      const board=rows.some(({feed,event})=>feed.id==='troy-board' ||
        (feed.id==='troy-district' && /^TSD Board (?:Workshop|of Education Meeting)\b/i.test(event.title)));
      const visible=rows.filter(({feed})=>enabled.includes(feed.id) && (!filter || filter===feed.id));
      if (board && !enabled.includes('troy-board')) continue;
      if (!visible.length) continue;
      visible.sort((a,b)=>Number(a.feed.stale)-Number(b.feed.stale) || b.feed.syncedAt-a.feed.syncedAt);
      entries.push({...visible[0].event,publicSources:rows.map(r=>r.feed.id)});
    }
    return entries;
  }
  return {publicEntries,schoolZone,wall,day,advance,validDay,fromWall,cutoff,reference,merge,project,normalize,applyChanges,calendar,span};
})();

// The Node calendar adapter uses the same validation and timezone conversion as the dashboard.
if (typeof document === 'undefined') globalThis.Academic = Academic;
