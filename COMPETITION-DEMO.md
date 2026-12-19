# Competition Demo V1

## Run and record

Serve this branch from the repository root with `python3 -m http.server 8080 --bind 127.0.0.1 --directory docs` and visit <http://127.0.0.1:8080/demo.html>. Use HTTP on localhost or HTTPS on Pages for module loading and secure browser APIs. No server configuration, credentials, package installation or provider access is needed for this static route. The [Pages landing page](https://pqw-6533.github.io/student-academic-platform/) offers Student Sign-in and [Explore Demo](https://pqw-6533.github.io/student-academic-platform/demo.html). Only Student Sign-in leaves the static site.

Use a fresh browser profile, synthetic calendar samples and a 1280-pixel or wider viewport for recording. Choose **Reset demo** before each take. Leave the clock at Monday, October 5, 2026 at 15:15 Detroit time. The guided tour is optional. The demo date selector advances through the recording week, without simulating time passage or undoing actions. Only reset rewinds the whole scenario.

### Four-minute walkthrough

| Time | Show | Point to make |
|---|---|---|
| 0:00–0:25 | Today → Jordan's briefing, overdue lab and next quiz | One schedule combines six classes, personal tasks and appointments. Point out the simulation label. |
| 0:25–0:50 | Open Pendulum lab report, expand the teacher attachment and create a Word draft. Type an outline and link the lab notebook. | Materials and work stay together. The draft is a local simulation. |
| 0:50–1:25 | Grade lab → Honors Physics. Enter 95 in the blank physics test row. Compare the projection with the period grade, then reset. Show PowerSchool. | Demonstrate real weighted math and distinguish the rounded report card and attendance from the Schoology gradebook. |
| 1:25–2:05 | Study planner → confirm the displayed hours and generate. Review the preview and accept the week. Open Calendar. | Point out protected Outlook and soccer time, deadline entries, personal blocks and the two printed half days. |
| 2:05–2:45 | Click the four changing presenter buttons in order. Open Updates, then Ask AI → What changed since yesterday? | A project moves earlier, homework appears, a score changes and a meeting overlaps a study block. |
| 2:45–3:25 | Study planner → regenerate and accept. Check any unscheduled minutes. Complete a block and revisit Today. | The student approves the change. The meeting stays fixed and no official due date is edited by the planner. |
| 3:25–4:00 | Ask what is due tomorrow. Jump to assignments. Show the calendar file controls or switch to Chinese and dark mode. | Explain that this is a repeatable simulation. District access and real model integration remain future work. |

## Implementation boundaries

- **Working locally** — grade projections, availability-based scheduling, preview/accept/reject, session edits, completion, assignment snapshot comparisons, unread history, district print labels, calendar files, navigation and reset. Sample state is in memory. Reload discards it. Grade drafts are local to a mounted calculator and reset when leaving or rebuilding the view.
- **Simulated** — Schoology snapshots, PowerSchool records, Outlook events, appointment changes, Word text drafts and OneDrive selections. The assistant uses bounded scripted intents and the current read models. There are no model calls, live subscriptions, school submissions, actual Office documents, delivery services or external writes.
- **Existing live dashboard** — the shared calculator reads a copy of each period and never writes through to a provider. Refreshing the dashboard can clear a draft. Classic stays unchanged. Microsoft permissions, authentication, account storage and APIs are unchanged.
- **Future validation** — real PowerSchool access, real AI with consent and data minimization, school grading policy discovery, live Microsoft validation after approval, district schedule revisions and emergency changes. The prototype does not claim approval or official affiliation.

### Source map and contracts

| Module | Responsibility |
|---|---|
| `docs/demo.html`, `docs/demo/ui.js`, `docs/demo/demo.css` | Static entry, accessible native controls, bilingual views and local action dispatch. Synthetic course names and materials remain in English. |
| `docs/demo/scenario.js` | Constructs a fresh object graph, normalized events and a three-week task history. Stable IDs connect grades, documents and sessions. A presenter update compares old and new task snapshots for additions, score changes and deadline changes. Missing rows never imply deletion. |
| `docs/demo/providers.js` | Record provider returns course and attendance projections. The office adapter validates assignment and file references. The scripted provider returns a briefing or plain text plus an optional internal destination. The UI escapes text and requires explicit actions. A networked replacement would require a separate authorized environment. |
| `docs/grade-lab.js` | Pure points and weighted projection, inverse score calculation and shared calculator view. Empty groups are omitted and positive active weights normalized. Blank, excused, excluded and invalid scores or denominators are ignored. Missing work is not automatically a zero. Extra-credit scores may be entered. Target feasibility assumes at most full credit on the next assessment. The target applies to an additional item after all currently included rows. |
| `docs/demo/planner.js` | Greedy scheduling ranks deadline, priority, difficulty and remaining work. Assignments are split into blocks of up to 35 or 45 minutes. Only student-confirmed windows are eligible. Breaks separate sessions. Unknown weekdays use a conservative 16:00 floor. Half days allow 13:00. Known events block time. Overdue tasks can be scheduled as catch-up. A feasible global optimum is not guaranteed. Remaining minutes are reported in the preview. Accept revalidates and replaces unfinished blocks, keeping completed history. |
| `docs/academic.js`, `docs/school-days.js`, `docs/outlook-model.js` | Shared Detroit time conversion, normalized deadline events, published term evidence and Graph mock shaping. The demo loads no public feeds. Normalized personal sessions remain separate from deadlines. Live Node code imports the same Outlook implementation through `lib/outlook.js`. |
| `docs/demo/files.js` | Bounded snapshot preview, selection and duplicate UID filtering. Single events only, up to 100 per file and 128 KiB. Day-only and timed entries use exclusive ends. URLs, attendees and descriptions are ignored. Recurrence, duration-only files and custom timezones are outside this demo subset. Weekly exports omit descriptions and use opaque tab-local IDs. Titles are masked by default. Dates and times are still visible. The existing live import/export remains separate. |

The demo runs without the live bootstrap, storage clients, server or authorization code. Its CSP blocks connections, form destinations and non-local scripts. It does share the host origin when served alongside the live app. No origin-level security boundary is implied. Use a separate static origin for stronger hosting isolation. Do not enter real information. The local iCalendar browser bundle and MPL license are copied from the locked `ical.js` package. Update both files from `node_modules/ical.js` when upgrading. The test suite compares the bundle byte for byte.

## Verification

Run `npm ci --ignore-scripts --no-audit --no-fund`, then `npm test` under Node 22.13+ and 24 in UTC, America/Detroit and Asia/Shanghai. The grade and demo tests include inverse math, zero and empty totals, schedule changes, stale previews, deadlines, session validation, masking and deterministic reset. With Playwright installed and CHROMIUM_PATH set, run `python3 test/demo_browser.py`, `python3 test/browser.py` and `python3 test/workspace_browser.py`. The static fixture blocks non-asset requests and traps account storage and network API access. The workspace fixture verifies the live calculator against synthetic data and checks reduced motion. CI also runs isolated container recovery.
