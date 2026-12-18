import { dueInstant } from './time.js';

// Schoology REST records -> dashboard contract. Only this adapter interprets
// provider grade flags, period identifiers and local date strings.
const itemKey = (section, id) => String(section) + ':' + String(id);
const status = a => ({ 1: 'Excused', 2: 'Incomplete', 3: 'Missing' })[Number(a?.exception)]
  || (Number(a?.pending) === 1 ? 'Pending' : null);

// Keep source identifiers separate. A section title is never an identity.
export function mapSummary({me, sections, gradeSections, perSection, extra, extraInfo, errors}) {
  errors = [...errors];
  const uid = me.uid;
  const ambiguousGrades = new Set();
  // section + assignment_id -> grade info, section_id -> final grade
  const grades = new Map();
  const finals = new Map();
  for (const gs of gradeSections) {
    for (const period of gs.period || []) {
      for (const item of period.assignment || []) {
        const key = itemKey(gs.section_id, item.assignment_id);
        const previous = grades.get(key);
        if (previous && (previous.grade !== item.grade || status(previous) !== status(item))) {
          ambiguousGrades.add(key);
          errors.push({ scope: 'gradeConflict', sectionId: gs.section_id });
        }
        grades.set(key, item);
      }
    }
    const fg = (gs.final_grade || []).filter((f) => f.grade != null && f.grade !== '');
    const overall = fg.filter(f => String(f.period_id) === '0' || f.period_id == null);
    if (overall.length === 1) finals.set(String(gs.section_id), overall[0].grade);
    else if (fg.length) errors.push({ scope: 'overall', sectionId: gs.section_id });
  }

  const courses = [];
  const assignments = [];
  const titles = new Map(); // section + assignment id -> { title, url }
  sections.forEach((sec, i) => {
    const course = [sec.course_title, sec.section_title].filter(Boolean).join(' · ');
    const r = perSection[i];
    courses.push({ id: sec.id, title: course, grade: finals.get(String(sec.id)) ?? null, error: r.status === 'rejected' ? 'assignments' : null, current: true });
    if (r.status !== 'fulfilled') return;
    for (const a of r.value) {
      titles.set(itemKey(sec.id, a.id), { title: a.title, url: a.web_url || null });
      const key = itemKey(sec.id, a.id);
      const g = ambiguousGrades.has(key) ? null : grades.get(key);
      const dueAt = dueInstant(a.due);
      if (a.due && dueAt === null) errors.push({scope:'deadline', sectionId:sec.id});
      assignments.push({
        dueAt, invalidDue: Boolean(a.due && dueAt === null),
        hasDropbox: String(a.allow_dropbox) === '1',
        submission: 'unknown',
        id: a.id,
        sectionId: sec.id,
        title: a.title,
        course,
        // students can turn work in when the assignment has a dropbox that isn't locked
        canSubmit: String(a.allow_dropbox) === '1' && !Number(a.dropbox_locked || 0),
        due: a.due || null, // "YYYY-MM-DD HH:MM:SS", school local time
        url: a.web_url || null,
        maxPoints: a.max_points != null ? Number(a.max_points) : null,
        grade: g && g.grade != null && g.grade !== '' ? g.grade : null,
        status: status(g),
        type: a.type || 'assignment',
        description: String(a.description || '').slice(0, 2000),
      });
    }
  });

  // Courses that only appear in the gradebook (e.g. last semester): look up their names.
  extra.forEach((gs, i) => {
    const info = extraInfo[i].status === 'fulfilled' ? extraInfo[i].value : {};
    const title = [info.course_title, info.section_title].filter(Boolean).join(' · ') || `Course ${gs.section_id}`;
    courses.push({ id: gs.section_id, title, grade: finals.get(String(gs.section_id)) ?? null, error: null, current: false });
  });

  const TYPE = { assignment: 'Assignment', discussion: 'Discussion', assessment: 'Test/Quiz', assessment_v2: 'Test/Quiz', document: 'Document' };
  const empty = (v) => v === null || v === undefined || v === '';
  for (const c of courses) {
    const gs = gradeSections.find((x) => String(x.section_id) === String(c.id));
    if (!gs) {
      c.gradebook = null;
      continue;
    }
    const cats = new Map((gs.grading_category || []).map((g) => [String(g.id), g.title]));
    const finalsBy = new Map((gs.final_grade || []).map((f) => [String(f.period_id), f]));
    c.gradebook = (gs.period || []).map((p) => {
      const f = finalsBy.get(String(p.period_id));
      return {
        start: Number(p.start) || null,
        title: p.period_title || 'Grading period',
        grade: f && !empty(f.grade) ? f.grade : null,
        categories: ((f && f.grading_category) || [])
          .filter((g) => !empty(g.grade))
          .map((g) => ({ title: cats.get(String(g.category_id)) || 'Category', grade: g.grade })),
        items: (p.assignment || [])
          .map((a) => {
            const t = titles.get(itemKey(c.id, a.assignment_id));
            return {
              title: t?.title || `${TYPE[a.type] || 'Item'} (title hidden by Schoology)`,
              url: t?.url || null,
              grade: empty(a.grade) ? null : a.grade,
              max: empty(a.max_points) ? null : Number(a.max_points),
              status: status(a),
              category: cats.get(String(a.category_id)) || null,
              comment: a.comment || null,
              when: a.timestamp ? a.timestamp * 1000 : null,
            };
          })
          .sort((x, y) => (y.when || 0) - (x.when || 0)),
      };
    });
  }
  for (const course of courses) {
    if (course.gradebook?.every(period => period.start)) course.gradebook.sort((a,b) => b.start - a.start);
  }
  return {
    provider: 'schoology',
    sync: { complete: !errors.length, errors },
    user: { name: me.name_display || [me.name_first, me.name_last].filter(Boolean).join(' '), uid, picture: me.picture_url || null },
    courses,
    assignments,
    fetchedAt: new Date().toISOString(),
  };
}
