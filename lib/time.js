// District wall times follow the school calendar. Explicit offsets take precedence.
const wall = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Detroit', dateStyle: 'short', timeStyle: 'medium', hourCycle: 'h23'
});
export function dueInstant(raw) {
  if (typeof raw !== 'string') return null;
  const match = /^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d)(:\d\d)?(Z|[+-]\d\d:\d\d)?$/.exec(raw);
  if (!match) return null;
  const [, day, hm, seconds = ':00', offset] = match;
  const iso = day + 'T' + hm + seconds;
  const base = Date.parse(iso + 'Z');
  if (!Number.isFinite(base) || !new Date(base).toISOString().startsWith(iso)) return null;
  if (offset) {
    const instant = Date.parse(iso + offset);
    return Number.isFinite(instant) ? instant : null;
  }
  // Reject nonexistent and ambiguous times rather than silently moving a deadline.
  const candidates = [4,5].map(h => base + h * 3600000)
    .filter(ts => wall.format(ts) === iso.replace('T', ' '));
  return candidates.length === 1 ? candidates[0] : null;
}
