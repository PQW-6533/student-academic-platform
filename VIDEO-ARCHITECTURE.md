# Technical animation reference

Show two separate diagrams. Use solid arrows for implemented flows. Keep future services outside the diagrams and label them “Requires authorization and validation”.

## Live application design

```text
Schoology → authenticated server requests → normalized summary + completeness
                                                      ↓
Manual input → session and owner checks → SQLite → Academic Workspace
                                                      ↓
Troy public feeds → bounded server cache → calendar + dashboard ← print evidence
                                                      ↓
                                   local what-if calculations
```

Suggested animation labels and verified boundaries

- **Collect with permission.** The Node server requests the signed-in student’s Schoology courses, assignments, grades and submission information. API-key access and administrative approval for a registered sign-in app are separate issues. Never show a real key or sign-in.
- **Validate and normalize.** Request guards check allowed fields and limits. The summary checks account identity and reports incomplete data separately for grades, assignments, deadlines and submissions. Missing evidence stays uncertain. Data validation cannot guarantee a provider’s accuracy.
- **Keep personal work separate.** The server derives the workspace owner from the authenticated account and provider identity. Owner-scoped SQLite records, version checks and transactions protect personal edits. The dashboard combines official values with personal tasks and overrides. A personal completion check does not submit work. A separate live Turn in action can submit to Schoology.
- **Combine calendars.** The server refreshes fixed public iCalendar sources every six hours, with shared caching independent of student credentials. The school-day model evaluates print and feed evidence. Missing events do not prove attendance. Calendar notices cannot change official deadlines. No automated snow-day guarantee.
- **Estimate locally.** Grade lab computes points or weighted what-if scores in the browser. Students must verify grading assumptions. It never submits a grade change. The automatic study planner and scripted assistant shown in this video run in the standalone demo.
- **Protect credentials.** Saved Schoology API keys and secrets use AES-256-GCM with a key derived using scrypt, the site username, password and a per-record salt. Site passwords use salted scrypt hashes. Session credentials are sealed using the session token. The server processes credentials while fulfilling authorized requests. These protections do not imply that all academic data is encrypted at rest or end-to-end encrypted.

Source checks for the editor: `server.js`, `lib/guard.js`, `lib/auth.js`, `lib/vault.js`, `lib/account.js`, `lib/workspace.js`, `lib/schoology.js`, `lib/summary.js`, `lib/public-calendar.js`, `docs/academic.js`, `docs/school-days.js`, `docs/grade-lab.js`.

## Standalone competition demo

```text
Static files → synthetic classes, tasks, scores, mock appointments and clock
                                 ↓
                    in-memory state in one tab
                      ├→ scripted briefing and question responses
                      ├→ local grade calculator → estimate
                      ├→ snapshot differences → Updates
                      └→ confirmed hours + commitments + printed school days
                                 ↓
                       deterministic study preview
                                 ↓
                   edit / reject / explicitly accept
                                 ↓
                    personal demo calendar in memory
```

Suggested labels: **Sample week → Identify changes → Propose time blocks → Student reviews → Personal plan**. Show a separate arrow for the student’s second approval. A declined preview leaves accepted blocks in place. A replacement keeps completed sessions and external commitments. The scheduling rules rank deadlines, priority, difficulty and estimated work, check availability and breaks, and report any remaining minutes. They cannot guarantee an optimal plan.

- The static page loads local assets. Its content security policy blocks connection APIs and form submissions. Demo code uses synthetic data, no account session, no database and no AI endpoint. An origin shared with another app is not a security sandbox. Reset or reload clears in-memory changes. Files a user downloads remain on their device.
- Schoology, Microsoft 365 and PowerSchool interactions in the recording are simulated. The demo uses printed district dates without live feed requests. A presenter triggers the changes. Updates stay inside the demo. There is no email, SMS or device push delivery.
- The grade calculation is real. In the sample physics course, assessments contribute 70% and coursework 30%. The initial calculation is 0.70 × 79 + 0.30 × 92 = 82.90. Adding 95/100 makes the assessment average (237 + 95) / 400 = 83%, yielding 85.70%. The separate Algebra II update leaves this calculation intact.

Source checks: `docs/demo.html`, `docs/demo/scenario.js`, `docs/demo/providers.js`, `docs/demo/planner.js`, `docs/demo/ui.js`, `test/demo_browser.py`.

## Claims to avoid

Avoid “live AI watches student accounts”, “all districts/providers approved”, “the app guarantees a grade”, “all student data is encrypted”, “the planner automatically changes assignments” or “instant push alerts”. Say “Our prototype uses a synthetic week and scripted responses. Students review the plan and decide what to accept.” Future real Microsoft access depends on tenant permissions. PowerSchool, Google services or a model provider would need appropriate approval, scoped access, privacy review and testing before handling real student information.
