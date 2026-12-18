import { mapSummary } from './schoology-model.js';

// Turned-in work stays turned in: remember confirmed submissions (bounded) so each refresh
// only asks Schoology about assignments that weren't turned in yet.
const submitted = new Set();
const CHECK_DAYS = 120;
function rememberSubmitted(key) {
  if (submitted.size >= 20000) submitted.delete(submitted.values().next().value);
  submitted.add(key);
}

/** Mark ungraded dropbox assignments the student already turned in (submission: 'confirmed'). */
async function markSubmitted(s, summary) {
  const uid = String(summary.user.uid);
  const since = Date.now() - CHECK_DAYS * 86400_000;
  const todo = summary.assignments.filter(a => a.hasDropbox && a.grade == null && a.status !== 'Excused'
    && (a.dueAt == null || a.dueAt >= since));
  const keyOf = a => uid + ':' + a.sectionId + ':' + a.id;
  const ask = todo.filter(a => !submitted.has(keyOf(a)));
  await collect(ask, async a => {
    const revisions = await s.submissions(String(a.sectionId), String(a.id), uid);
    if (revisions.some(r => [0, '0'].includes(r.draft))) rememberSubmitted(keyOf(a)); // a sent, non-draft revision
  }, [], 'submission');
  for (const a of todo) if (submitted.has(keyOf(a))) a.submission = 'confirmed';
}

async function collect(items, fetchItem, errors, scope, onEach = null) {
  let index = 0;
  const results = [];
  async function worker() {
    while (index < items.length) {
      const i = index++;
      try {
        results[i] = { status: 'fulfilled', value: await fetchItem(items[i]) };
      } catch {
        errors.push({ scope, sectionId: items[i].id ?? items[i].section_id });
        results[i] = { status: 'rejected' };
      }
      onEach?.(i, results[i]);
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
 *   sync: {complete: boolean, errors: Array<{scope:string, sectionId?:string|number}>}}} Summary
 * @returns {Promise<Summary>}
 */
/** onPartial(summary): called with each stage (grades, then every course's assignments) when streaming. */
export async function buildSummary(s, account = null, onPartial = null) {
  // The account already stores the student's Schoology ID (checked when the key was linked), so
  // start loading right away and run "who am I" (/users/me, ~2 s: it redirects once) at the same
  // time instead of first. Its answer still guards against a key that now belongs to someone else.
  // Sign in with Schoology has no saved account, so it asks first.
  const knownUid = account && /^\d+$/.test(String(account.uid ?? '')) ? account.uid : null;
  const whoAmI = s.me();
  if (knownUid != null) whoAmI.catch(() => {}); // awaited below; avoid an unhandled rejection meanwhile
  const uid = knownUid ?? (await whoAmI).uid;
  try {
    return await load(s, uid, whoAmI, onPartial);
  } catch (e) {
    await whoAmI; // a changed identity (409) is the real reason; report it instead
    throw e;
  }
}

async function load(s, uid, whoAmI, onPartial) {
  const errors = [];
  const [sections, gradeSections] = await Promise.all([
    s.sections(uid),
    s.grades(uid).catch(() => { errors.push({ scope: 'grades' }); return []; })
  ]);
  const known = new Set(sections.map(sec => String(sec.id)));
  const extra = gradeSections.filter(gs => !known.has(String(gs.section_id)));
  const perSection = sections.map(() => ({ status: 'pending' }));
  const extraInfo = extra.map(() => ({ status: 'pending' }));
  const checkIdentity = async () => {
    const me = await whoAmI; // throws 409 if the key now belongs to a different student
    if (String(me.uid) !== String(uid)) throw Object.assign(new Error('Account identity changed'), { status: 409 });
    return me;
  };
  // Partial results go out only after the identity check passed.
  let me = onPartial ? await checkIdentity() : null;
  const emit = () => {
    if (!onPartial) return;
    try { onPartial({ ...mapSummary({ me, sections, gradeSections, perSection, extra, extraInfo, errors: [] }), partial: true }); } catch {}
  };
  emit(); // stage 1: courses and grades
  let extraLeft = extra.length;
  await Promise.all([
    collect(sections, sec => s.assignments(sec.id), errors, 'assignments', (i, r) => { perSection[i] = r; emit(); }),
    collect(extra, gs => s.section(gs.section_id), errors, 'course', (i, r) => { extraInfo[i] = r; if (--extraLeft === 0) emit(); }),
  ]);
  me = await checkIdentity();
  const summary = mapSummary({ me, sections, gradeSections, perSection, extra, extraInfo, errors });
  if (onPartial && summary.assignments.some(a => a.hasDropbox && a.grade == null)) onPartial({ ...summary, partial: true });
  await markSubmitted(s, summary).catch(() => {}); // best effort: unknown stays unknown
  return summary;
}
