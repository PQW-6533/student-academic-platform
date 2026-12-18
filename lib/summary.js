import { mapSummary } from './schoology-model.js';

// Diagnostic codes are chosen here, never copied from provider payloads or exception messages.
function failureReason(error) {
  if (error?.name === 'TimeoutError' || error?.status === 504) return 'timeout';
  switch (error?.status) {
    case 401:
    case 403: return 'forbidden';
    case 404: return 'notFound';
    case 429: return 'rateLimit';
    case 502: return 'badResponse';
    case 503: return 'unavailable';
    default: return 'requestFailed';
  }
}

function syncStatus(failures) {
  const errors = [];
  for (const {scope, reason} of failures) {
    const group = errors.find(e => e.scope === scope && e.reason === reason);
    if (group) group.count++;
    else errors.push({scope, reason, count: 1});
  }
  const failed = new Set(errors.map(e => e.scope));
  return {
    complete: errors.length === 0,
    completeness: {
      grades: !failed.has('grades') && !failed.has('overall'),
      assignments: !failed.has('assignments'),
      deadlines: !failed.has('deadline'),
      submissions: !failed.has('submission'),
    },
    errors,
  };
}

// Turned-in work stays turned in: remember confirmed submissions (bounded) so each refresh
// only asks Schoology about assignments that weren't turned in yet.
const submitted = new Set();
const CHECK_DAYS = 120;
function rememberSubmitted(key) {
  if (submitted.size >= 20000) submitted.delete(submitted.values().next().value);
  submitted.add(key);
}

/** Mark ungraded dropbox assignments the student already turned in (submission: 'confirmed'). */
async function markSubmitted(s, summary, errors) {
  const uid = String(summary.user.uid);
  const since = Date.now() - CHECK_DAYS * 86400_000;
  const todo = summary.assignments.filter(a => a.hasDropbox && a.grade == null && a.status !== 'Excused'
    && (a.dueAt == null || a.dueAt >= since));
  const keyOf = a => uid + ':' + a.sectionId + ':' + a.id;
  const ask = todo.filter(a => !submitted.has(keyOf(a)));
  // Use the remaining request budget on the 14-day statistic first.
  const now = Date.now();
  const recent = a => a.dueAt != null && a.dueAt < now && now - a.dueAt < 14 * 86400_000;
  ask.sort((a, b) => Number(recent(b)) - Number(recent(a)));
  const checks = await collect(ask, async a => {
    const revisions = await s.submissions(String(a.sectionId), String(a.id), uid);
    if (revisions.some(r => [0, '0'].includes(r.draft))) rememberSubmitted(keyOf(a)); // a sent, non-draft revision
  }, errors, 'submission');
  checks.forEach((result, i) => {
    if (result.status === 'rejected') ask[i].submissionCheckFailed = true;
  });
  for (const a of todo) if (submitted.has(keyOf(a))) a.submission = 'confirmed';
}

async function collect(items, fetchItem, errors, scope) {
  let index = 0;
  const results = [];
  async function worker() {
    while (index < items.length) {
      const i = index++;
      try {
        results[i] = { status: 'fulfilled', value: await fetchItem(items[i]) };
      } catch (error) {
        errors.push({ scope, reason: failureReason(error) });
        results[i] = { status: 'rejected' };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, items.length) }, worker));
  return results;
}

/**
 * @typedef {{id: string|number, sectionId: string|number, dueAt: number|null,
 *   invalidDue: boolean, grade: string|number|null, status: string|null,
 *   submission: 'unknown'|'confirmed', canSubmit: boolean}} Assignment
 * @typedef {{provider: string, user: {uid: string|number}, fetchedAt: string,
 *   courses: Array<object>, assignments: Assignment[],
 *   sync: {complete: boolean, completeness: {grades:boolean, assignments:boolean,
 *     deadlines:boolean, submissions:boolean}, errors: Array<{scope:string, reason:string, count:number}>}}} Summary
 * @returns {Promise<Summary>}
 */
export async function buildSummary(s) {
  const me = await s.me();
  const uid = me.uid;
  const errors = [];
  const [sections, gradeSections] = await Promise.all([
    s.sections(uid),
    s.grades(uid).catch(error => { errors.push({ scope: 'grades', reason: failureReason(error) }); return []; })
  ]);
  const perSection = await collect(sections, sec => s.assignments(sec.id), errors, 'assignments');
  const known = new Set(sections.map(sec => String(sec.id)));
  const extra = gradeSections.filter(gs => !known.has(String(gs.section_id)));
  const extraInfo = await collect(extra, gs => s.section(gs.section_id), errors, 'course');
  const summary = mapSummary({ me, sections, gradeSections, perSection, extra, extraInfo, errors });
  await markSubmitted(s, summary, errors);
  summary.sync = syncStatus(errors);
  return summary;
}
