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
  const gradesById = new Map(); // assignment id -> grade items kept under old sections
  const currentIds = new Set(sections.map(sec => String(sec.id)));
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
        if (!currentIds.has(String(gs.section_id))) { // only old sections lend their grades
          const byId = gradesById.get(String(item.assignment_id)) || [];
          byId.push(item);
          gradesById.set(String(item.assignment_id), byId);
        }
      }
    }
    // Schoology labels the course's overall grade period_id "final" (older data: 0 or none).
    const fg = (gs.final_grade || []).filter((f) => f.grade != null && f.grade !== '');
    const overall = fg.filter(f => String(f.period_id) === 'final');
    const legacy = fg.filter(f => String(f.period_id) === '0' || f.period_id == null);
    const pick = overall.length === 1 ? overall[0] : legacy.length === 1 ? legacy[0] : null;
    if (pick) finals.set(String(gs.section_id), pick.grade);
    else if (overall.length > 1 || legacy.length > 1) errors.push({ scope: 'overall', sectionId: gs.section_id });
  }

  // Same assignment graded under an old section (schedule change): use it only if all copies agree.
  const otherSection = (id) => {
    const found = gradesById.get(String(id)) || [];
    if (!found.length) return undefined;
    const same = found.every(x => x.grade === found[0].grade && status(x) === status(found[0]));
    return same ? found[0] : undefined;
  };

  const courses = [];
  const assignments = [];
  const titlesById = new Map(); // assignment id -> { title, url }, any section
  const titles = new Map(); // section + assignment id -> { title, url }
  sections.forEach((sec, i) => {
    const course = [sec.course_title, sec.section_title].filter(Boolean).join(' · ');
    const r = perSection[i];
    courses.push({ id: sec.id, title: course, grade: finals.get(String(sec.id)) ?? null, error: r.status === 'rejected' ? 'assignments' : null, current: true, loading: r.status === 'pending' });
    if (r.status !== 'fulfilled') return;
    for (const a of r.value) {
      titles.set(itemKey(sec.id, a.id), { title: a.title, url: a.web_url || null });
      titlesById.set(String(a.id), { title: a.title, url: a.web_url || null });
      const key = itemKey(sec.id, a.id);
      const g = ambiguousGrades.has(key) ? null : (grades.get(key) ?? otherSection(a.id));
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
    if (extraInfo[i].status === 'pending') return; // still looking up its name (streaming)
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
            const t = titles.get(itemKey(c.id, a.assignment_id)) || titlesById.get(String(a.assignment_id));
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
  // After a schedule change Schoology keeps the grades under the old section. Show them in the
  // current course with the same name (only when the current one has no gradebook of its own).
  const courseName = (t) => t.split(' · ')[0].trim().toLowerCase();
  for (const old of courses.filter(c => !c.current && c.gradebook?.length)) {
    const matches = courses.filter(c => c.current && !c.gradebook && courseName(c.title) === courseName(old.title));
    if (matches.length !== 1) continue;
    const cur = matches[0];
    cur.gradebook = old.gradebook;
    if (cur.grade == null) cur.grade = old.grade;
    cur.mergedFrom = old.id;
    old.mergedInto = cur.id;
  }
  for (let i = courses.length - 1; i >= 0; i--) if (courses[i].mergedInto) courses.splice(i, 1);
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
