# Live Grade Calculator V2

Open **Courses → choose a course → What-if grade calculator** or expand it in **Grades**. Select a period, then an assessment. Upcoming work with a known deadline appears first. Enter points earned and the maximum, or a percentage when the maximum is known. A blank score clears that score from the projection. Enter **0** to count a zero.

Use **Add a future assessment** for work that has no matching provider record. Add as many as needed, then edit or remove them individually. **What do I need for a target grade?** solves for one selected ungraded or hypothetical item, replacing its current trial score, or one additional item with its own maximum and category. Other edits stay in effect. **Reset this edit** restores an imported item. **Reset scenario** clears the selected period's assumptions and edits.

## How to read a result

| Display | Meaning |
| --- | --- |
| Official | Schoology's numeric grade for the same section and period, if available |
| Baseline | Unedited imported scores under the selected model |
| Projected | The model after the current edits |
| Change | Projected minus baseline in percentage points |

A dash means the value is unavailable. An official 90%, modeled 86% and projected 89.5% imply a modeled gain of **3.5 points**. The projected number cannot establish a change in the official grade.

The comparison tolerates half the reporting unit, from 0.5 percentage points for an integer down to 0.005 for two or more decimal places. JSON numbers can lose trailing zeros. Matching within tolerance is a cross-check, never evidence for choosing a policy. Missing or inconsistent data, unsupported rules, manual settings and unknown policies all carry uncertainty warnings.

## Evidence from the existing integration

This review used repository code and synthetic fixtures. No student account, district payload or newly authorized endpoint was used. The client in `lib/schoology.js` already pages through `/users/{uid}/sections`, `/users/{uid}/grades` and `/sections/{id}/assignments`. The grade calculator adds no provider requests. `lib/summary.js` reports partial results. `lib/schoology-model.js` maintains the dashboard contract and `lib/gradebook.js` normalizes periods.

- The existing adapter consumes `section_id`, `period[].period_id`, period titles and starts, `assignment_id`, `category_id`, scores, maxima, exceptions, pending state and timestamps. Category definitions use `grading_category[].id`. Period and category totals can appear in `final_grade[]` and its nested `grading_category[]`. The new adapter retains the IDs and keeps a category average even without a period grade.
- Period totals require a unique matching period. Reserved course-wide identifiers `final`, legacy `0` and absent IDs cannot supply a period comparison. Period end and weight are retained when supplied. The model does not roll up a semester or year.
- The section assignment list supplies titles, due dates and sometimes missing maxima or category IDs. A new ungraded row requires an explicit matching `period_id`, `grading_period_id` or scalar `grading_period`. Category aliases include `category_id`, `grading_category_id` and scalar `grading_category`. Identical assignment IDs within a period count once. Conflicting copies are flagged and excluded. Section, period and assignment titles never place a score. Existing past-section display behavior keeps its source section and carries a partial-data warning.
- The repository does **not** establish that Troy exposes the grading method, weights, drop rules or special-credit semantics to a student. Optional synthetic contracts recognize only explicit `grading_method` values `points` and `weighted` on the period or section. Weighted mode needs numeric, nonnegative category `weight` values, a positive weight and category identities for participating rows. Related metadata conflicts and unsupported rules prevent automatic policy selection. “Provider method” describes explicit response fields. District semantics still need validation.
- Without a usable policy the calculator labels a raw-points trial **Unknown policy**. Under **Grading settings** choose total points or relative weights, add any missing categories, set their weights and assign each relevant assessment. A manual category choice applies to both sides of the comparison. **Use current assumptions** labels the settings as student supplied. Neither the overall grade nor a coincidentally matching baseline supplies weights.

## Calculation boundaries

`docs/grade-lab.js` is shared with Competition Demo. The live dashboard in `docs/app.js` passes normalized periods. The demo supplies its own synthetic scenarios.

- Points use 100 × total earned / total possible. Relative weights average the percentages of active categories in proportion to their weights. Each category uses points internally. Empty categories receive no weight until activated. A zero total active weight or missing required weight prevents a numeric result.
- Blank work has no denominator. A numeric zero counts, including on a missing item. The existing mapping treats exception 1 as excused, 2 as incomplete and 3 as missing. Pending, incomplete and missing work count only with an explicit score and produce a warning. Excused, explicitly dropped and conflicting items cannot be edited into the calculation.
- Scores above a positive maximum can model bonus points. A scored zero-maximum item cannot be modeled. Explicit extra-credit flags, final exams with special treatment, equal weighting per item, automatic drops and overrides require review. A fixed dropped flag does not predict which item a future drop rule will remove. Teacher rounding, curves, grade scales, custom exclusions and hidden work cannot be reconstructed from totals.
- For a fixed target item the engine evaluates 0 and full credit with that item included exactly once. Linear interpolation gives the required score, displayed rounded up to hundredths. A target beyond full credit is marked impossible without extra credit. A missing denominator or invalid input gives no answer.

## Refresh, privacy and verification

Drafts live in a browser memory `WeakMap` scoped to the authenticated dashboard, provider, user and course. A reload or sign-out ends the draft. No scenario goes to SQLite, browser storage or a provider. On refresh the dashboard reconciles all draft periods by source section and period ID. Matching rows keep edits through reordering. Changed scores, maxima, categories, exclusions or removed records clear affected edits. Policy and official-grade changes prompt review. Unstable identities can require a reset. Every complete synchronization advances the comparison snapshot even when the calculator is closed. A partial or failed snapshot cannot confirm removal. Previously opened periods retain their last available inputs with a warning until a complete result can reconcile them. An entirely new period without earlier inputs may show partial data. Review warnings are acknowledged separately for each period. Acknowledgment leaves uncertainty warnings in place. Reset affects only the selected period.

A repeated assignment ID across periods can represent cumulative work. Keep its scores separate, flag the overlap and borrow catalog metadata only for an explicit matching period. The combined course points display is withheld when a cumulative period could double-count work. Duplicate catalog entries with conflicting period, category, maximum or credit information are withheld from joins. Blank and invalid inputs differ. Invalid points or maximum values suppress the projection independently until corrected or reset.

### Manual comparison checklist

Use an approved test account only after district authorization. Keep names, IDs, credentials, screenshots and raw gradebooks out of issue reports.

1. Compare one points course and one weighted course with Schoology side by side. Confirm the section and exact period. Record only anonymized pass/fail results and the type of discrepancy.
2. Check category membership, periods, scores, maxima, blank work, real zeros, excused work, dropped scores and any missing or pending work. Confirm which optional policy fields are actually present and how the school defines them.
3. Reset the scenario. Independently sum points and category percentages. Compare **Category projections** and **Baseline** with the official period grade. Verify a missing period total stays blank even if the course has an overall grade.
4. Try one upcoming score in points and percent, then add another future item. Verify the target answer by entering the required score. Remove one change and reset the rest. Confirm the official display and Schoology remain unchanged.
5. Refresh after a known grade update. Confirm unaffected edits survive and changed records require review. Test switching courses, periods and accounts. Check English and Chinese at phone and desktop widths.
6. In an offline fixture force an assignment-list failure and a gradebook failure. Confirm uncertainty or manual-only mode. Never change a real grade to create a test condition.

Automated coverage lives in `test/grade-lab.test.js`, `test/grade-v2.test.js`, `test/dashboard.test.js`, `test/workspace_browser.py` and `test/demo_browser.py`. CI runs the Node suite in UTC, Detroit and Shanghai on Node 22 and 24. Chromium exercises the dashboard with intercepted data. Chromium and WebKit also exercise the shared live-mode component on a local static fixture. Docker checks SQLite recovery separately.
