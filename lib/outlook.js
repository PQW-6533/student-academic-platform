// Outlook calendar (read-only): Microsoft Graph calendarView rows -> the calendar's event shape.
// Nothing here is stored: each request reads Outlook again and the answer goes to the page only.
// Docs: https://learn.microsoft.com/graph/api/user-list-calendarview
import '../docs/academic.js';

const Academic = globalThis.Academic;
const text = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max) : '');
const SHOW = new Set(['free', 'tentative', 'busy', 'oof', 'workingElsewhere']);
export const MAX_DAYS = 70;

// The request asks for UTC. An all-day event is midnight to midnight, so its dates are read as written.
const utc = (t) => (/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/.test(t?.dateTime || '') && (t.timeZone ?? 'UTC') === 'UTC' ? Date.parse(t.dateTime.slice(0, 19) + 'Z') : NaN);
const date = (t) => (/^\d{4}-\d\d-\d\dT00:00:00/.test(t?.dateTime || '') ? t.dateTime.slice(0, 10) : null);

function shape(row) {
  const { key: id } = Academic.reference('outlook', 'me', 'event', row.id);
  const allDay = row.isAllDay === true;
  const startAt = allDay ? date(row.start) : utc(row.start);
  const endAt = allDay ? date(row.end) : utc(row.end);
  let url = null;
  try { const u = new URL(row.webLink); if (u.protocol === 'https:' && /(^|\.)(office\.com|office365\.com|outlook\.com|live\.com|cloud\.microsoft)$/.test(u.hostname)) url = u.href; } catch {}
  return Academic.normalize({
    id, kind: 'event', type: 'event', provider: 'outlook', account: 'me', externalId: row.id,
    title: text(row.subject, 300) || '—', startAt, endAt, allDay, point: startAt === endAt,
    timezone: Academic.schoolZone, color: '#0f6cbd', location: text(row.location?.displayName, 200),
    showAs: SHOW.has(row.showAs) ? row.showAs : null, repeats: ['occurrence', 'exception'].includes(row.type), url,
  });
}

/** -> {events, partial}. Cancelled events are left out; a row that makes no sense makes the list partial. */
export function shapeEvents(rows, complete = true) {
  const events = new Map();
  let partial = !complete;
  for (const row of rows) {
    if (row?.isCancelled) continue;
    try { const e = shape(row); events.set(e.id, e); } catch { partial = true; }
  }
  return { events: [...events.values()], partial };
}

/** from, to: first and last day shown. One day of margin covers any time zone the student picked. */
export function eventRange(from, to) {
  if (!Academic.validDay(from) || !Academic.validDay(to)) return null;
  const days = (Date.parse(to) - Date.parse(from)) / 864e5;
  if (days < 0 || days >= MAX_DAYS) return null;
  return { start: Academic.advance(from, -1) + 'T00:00:00Z', end: Academic.advance(to, 2) + 'T00:00:00Z' };
}

/** Sample rows in Microsoft's format (MS_MOCK=1), so they go through the same code as real ones. */
export function sampleRows({ start, end }) {
  const rows = [];
  const at = (day, time) => ({ dateTime: new Date(Academic.fromWall(`${day}T${time}`)).toISOString().slice(0, 19) + '.0000000', timeZone: 'UTC' });
  const timed = (day, name, from, to, location, extra = {}) => rows.push({ id: `sample-${name}-${day}`, subject: name, isAllDay: false,
    start: at(day, from), end: at(day, to), location: { displayName: location }, showAs: 'busy', type: 'occurrence', isCancelled: false,
    webLink: 'https://outlook.office.com/calendar/', ...extra });
  for (let day = start.slice(0, 10); day < end.slice(0, 10); day = Academic.advance(day, 1)) {
    const week = new Date(day).getUTCDay(), n = Number(day.slice(8));
    if (week === 2) timed(day, 'Robotics club', '15:00', '16:30', 'Room 214');
    if (week === 4) timed(day, 'Math tutoring', '14:30', '15:15', 'Library');
    if (week === 1 && n <= 7) timed(day, 'Counselor meeting', '10:15', '10:35', 'Counseling office', { type: 'singleInstance', showAs: 'tentative' });
    if (week === 5 && n > 7 && n <= 14) timed(day, 'Cancelled practice', '15:00', '17:00', 'Gym', { isCancelled: true });
    if (week === 3 && n > 14 && n <= 21) rows.push({ id: 'sample-drive-' + day, subject: 'Book drive', isAllDay: true, showAs: 'free', type: 'singleInstance',
      start: { dateTime: day + 'T00:00:00.0000000', timeZone: 'UTC' }, end: { dateTime: Academic.advance(day, 2) + 'T00:00:00.0000000', timeZone: 'UTC' }, location: { displayName: '' } });
  }
  return rows;
}
