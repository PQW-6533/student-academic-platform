import { dueInstant } from './time.js';

// Schoology REST records -> dashboard contract. Only this adapter interprets
// provider grade flags, period identifiers and local date strings.
const itemKey = (section, id) => String(section) + ':' + String(id);
const status = a => ({ 1: 'Excused', 2: 'Incomplete', 3: 'Missing' })[Number(a?.exception)]
  || (Number(a?.pending) === 1 ? 'Pending' : null);

// Keep source identifiers separate. A section title is never an identity.
export function mapSummary({me, sections, gradeSections, perSection, extra, extraInfo, errors}) {
  const gradesUnavailable = errors.some(e => e.scope === 'grades');
  const uid = me.uid;
  const ambiguousGrades = new Set();
  const ambiguousFinals = new Set();
  // section + assignment_id -> grade info, section_id -> final grade
  const grades = new Map();
  const gradesById = new Map(); // assignment id -> grade items kept under old sections
  const currentIds = new Set(sections.map(sec => String(sec.id)));
  const finals = new Map();
  const sameGrade = (a, b) => String(a.grade ?? '') === String(b.grade ?? '') && status(a) === status(b);
  for (const gs of gradeSections) {
    for (const period of gs.period || []) {
      for (const item of period.assignment || []) {
        const key = itemKey(gs.section_id, item.assignment_id);
        const previous = grades.get(key);
        if (previous && !sameGrade(previous, item) && !ambiguousGrades.has(key)) {
          ambiguousGrades.add(key);
          errors.push({ scope: 'gradeConflict', reason: 'conflict' });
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
    const totals = overall.length ? overall : legacy;
    if (totals.length && totals.every(f => String(f.grade) === String(totals[0].grade))) {
      finals.set(String(gs.section_id), totals[0].grade);
    } else if (totals.length) ambiguousFinals.add(String(gs.section_id));
  }

  // Same assignment graded under an old section (schedule change): use it only if all copies agree.
  const otherSection = (id) => {
    const found = gradesById.get(String(id)) || [];
    if (!found.length) return undefined;
    if (found.every(x => sameGrade(x, found[0]))) return found[0];
    return null; // conflicting evidence, distinct from no grade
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
      if (g === null && !ambiguousGrades.has(key)) errors.push({scope:'gradeConflict', reason:'conflict'});
      // A zero date is a placeholder for undated work, not a calendar deadline.
      const due = /^0000-00-00([ T]00:00:00)?$/.test(a.due) ? null : a.due || null;
      // Keep a plain date for display. Existing revision windows use a numeric
      // comparison boundary at the end of that school day, even across DST.
      const plain = typeof due === 'string' && /^\d{4}-\d\d-\d\d$/.test(due);
      const instant = dueInstant(plain ? due + ' 23:59:59' : due);
      const dueAt = plain && instant != null ? instant + 999 : instant;
      if (due && dueAt === null) errors.push({scope:'deadline', reason:'invalidDate'});
      assignments.push({
        dueAt, dueDay:plain && dueAt != null ? due : null, invalidDue: Boolean(due && dueAt === null),
        gradeUnknown: gradesUnavailable || g === null,
        hasDropbox: String(a.allow_dropbox) === '1',
        submission: 'unknown',
        id: a.id,
        sectionId: sec.id,
        title: a.title,
        course,
        // students can turn work in when the assignment has a dropbox that isn't locked
        canSubmit: String(a.allow_dropbox) === '1' && !Number(a.dropbox_locked || 0),
        due, // "YYYY-MM-DD HH:MM:SS", school local time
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
  // After a schedule change Schoology keeps the grades under the old section. Show them in the current
  // course of the same name, if that one has no gradebook of its own and the evidence names exactly one:
  //   shared assignment IDs  the same work is in both (a schedule change keeps the IDs)
  //   name only              accepted when this is the only pair with that name and the current course
  //                          has no assignments to compare yet
  // More than one possibility: the grade is unknown, never a pick that depends on Schoology's order.
  const courseName = (t) => t.split(' · ')[0].trim().toLowerCase();
  const workIn = new Map(courses.map(c => [c, new Set((gradeSections.find(gs => String(gs.section_id) === String(c.id))?.period || [])
    .flatMap(p => p.assignment || []).map(a => String(a.assignment_id)))]));
  sections.forEach((sec, i) => { // courses starts with the current sections, in this order
    if (perSection[i].status === 'fulfilled') for (const a of perSection[i].value) workIn.get(courses[i]).add(String(a.id));
  });
  const loaded = (c) => perSection[courses.indexOf(c)].status;
  const past = courses.filter(c => !c.current && c.gradebook?.length);
  const sameName = (c) => (o) => courseName(o.title) === courseName(c.title);
  const shares = (a, b) => [...workIn.get(a)].some(id => workIn.get(b).has(id));
  const proof = new Map(past.map(old => [old, courses.filter(c => c.current && sameName(old)(c) && shares(c, old))]));
  const merges = [];
  for (const cur of courses.filter(c => c.current && !c.gradebook)) {
    const proven = past.filter(old => proof.get(old).includes(cur));
    let found = proven, clear = proven.length === 1 && proof.get(proven[0]).length === 1;
    if (!proven.length) {
      if (loaded(cur) === 'pending') continue; // still loading: decide when its assignments are here
      // Assignments that match nothing mean the past course was a different one, not this one.
      if (loaded(cur) === 'fulfilled' && workIn.get(cur).size) continue;
      found = past.filter(old => sameName(cur)(old) && !proof.get(old).length);
      clear = loaded(cur) === 'fulfilled' && found.length === 1 && courses.filter(c => c.current && sameName(cur)(c)).length === 1;
    }
    if (clear) merges.push([cur, found[0]]);
    else if (found.length && cur.grade == null) {
      cur.gradeUnknown = true; // the candidates stay listed as past courses
      errors.push({ scope: 'overall', reason: 'ambiguous' });
    }
  }
  for (const [cur, old] of merges) {
    cur.gradebook = old.gradebook;
    if (cur.grade == null) cur.grade = old.grade;
    cur.mergedFrom = old.id;
    old.mergedInto = cur.id;
  }
  for (let i = courses.length - 1; i >= 0; i--) if (courses[i].mergedInto) courses.splice(i, 1);
  // Conflicts in a past course only affect the mean if that course supplies a current grade.
  for (const id of ambiguousFinals) {
    const current = courses.some(c => c.current && (String(c.id) === id ||
      (c.grade == null && String(c.mergedFrom) === id)));
    errors.push({scope: current ? 'overall' : 'pastOverall', reason: 'conflict'});
  }
  // Points: graded items with a numeric score and a maximum (excused items don't count).
  for (const course of courses) {
    let earned = 0, possible = 0;
    for (const period of course.gradebook || []) for (const it of period.items) {
      const g = Number(it.grade), m = Number(it.max);
      if (it.status === 'Excused' || it.grade == null || !Number.isFinite(g) || !(m > 0)) continue;
      earned += g; possible += m;
    }
    course.points = possible ? { earned: Math.round(earned * 100) / 100, possible: Math.round(possible * 100) / 100 } : null;
  }
  for (const course of courses) {
    if (course.gradebook?.every(period => period.start)) course.gradebook.sort((a,b) => b.start - a.start);
  }
  return {
    provider: 'schoology',
    user: { name: me.name_display || [me.name_first, me.name_last].filter(Boolean).join(' '), uid, picture: me.picture_url || null },
    courses,
    assignments,
    fetchedAt: new Date().toISOString(),
  };
}
