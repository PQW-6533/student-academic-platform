import { mapSummary } from './schoology-model.js';

async function collect(items, fetchItem, errors, scope) {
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
export async function buildSummary(s) {
  const me = await s.me();
  const uid = me.uid;
  const errors = [];
  const [sections, gradeSections] = await Promise.all([
    s.sections(uid),
    s.grades(uid).catch(() => { errors.push({ scope: 'grades' }); return []; })
  ]);
  const perSection = await collect(sections, sec => s.assignments(sec.id), errors, 'assignments');
  const known = new Set(sections.map(sec => String(sec.id)));
  const extra = gradeSections.filter(gs => !known.has(String(gs.section_id)));
  const extraInfo = await collect(extra, gs => s.section(gs.section_id), errors, 'course');
  return mapSummary({ me, sections, gradeSections, perSection, extra, extraInfo, errors });
}
