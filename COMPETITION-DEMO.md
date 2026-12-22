# Competition Demo V1.2

## Set up one continuous take

Use the V1.2 branch locally. The public site stays on its previously published version until a separate release. From the repository root run

```sh
python3 -m http.server 8080 --bind 127.0.0.1 --directory docs
```

Open <http://127.0.0.1:8080/demo.html> in a fresh browser profile. Use a 1920 × 1080 landscape content area at 100% zoom. Record the tab only, silence notifications and keep the synthetic data notice visible in the opening shot. No credentials or application server are required. Use only the demo route. The graduation-cap logo opens the landing page.

Click **Reset demo** and confirm once per take. Check **Overview**, English, light theme, Michael, Mon Oct 5, 2026, 15:15 Detroit, 8 tasks under To do, 1 overdue, 420 minutes and 3 unread updates. Keep the clock fixed. Stay in this tab without reloading through the assistant scene. Leave the tour and presenter panel closed until needed.

## Recording sequence

The [shot list](VIDEO-RECORDING-GUIDE.md) provides the narration cues and capture lengths. Use the [technical animation reference](VIDEO-ARCHITECTURE.md) for the separate architecture segment.

1. **Overview**. Hold on Michael’s six classes, overdue Pendulum lab report, Gatsby outline due tonight and Tuesday’s Quadratics quiz. Point to the counselor follow-up and soccer practice beside the scripted briefing.
2. **Build my study plan →**. Keep Mon–Fri, 4–9 PM and a 10-minute break. Click **Confirm availability & generate**. Show 420 scheduled minutes, 0 unscheduled and 14 sessions. Expand **Edit time** on a draft block to show the controls and collapse without saving. **Reject** discards a proposal. Use **Accept week** for this take.
3. Click **Calendar** inside the accepted plan. Monday shows the study blocks alongside the counselor appointment and soccer. The lab fits 16:30–17:00. Scroll to the top if necessary.
4. Open **Presenter controls → Apply all four changes** once. The panel closes and Updates opens. The project moves from Fri Oct 9 at 21:00 to Wed Oct 7 at 19:00. Vector warm-up is due Tue at 21:00. Algebra II changes from 90 to 94 on one check. A 20:40 Monday team meeting overlaps club sign-up preparation. Three accepted blocks need review, including two project blocks. The accepted calendar has not been replaced.
5. In the changes card click **Study planner → Preview updated week**. Show Proposed changes alongside 440 minutes, 0 unscheduled and 15 sessions. On mobile tap **Compare**. Club preparation moves to Tuesday 17:00, Vector warm-up starts Tuesday 16:30 and the project finishes Wednesday 18:55. Click **Accept week** again. For an optional cutaway, click **Calendar**, show Monday’s meeting, then select **6** for the revised Tuesday agenda.
6. At the top click **Grade lab**. Verify **Honors Physics → Forces and Motion test**. Enter **95** in the blank score field and leave the maximum at **100**. Show 82.90% official, 85.70% projected and +2.80 percentage points. The simulated official score stays unchanged.
7. Click **Updates**. Hold on the same four changes. The active warning has cleared. Full history retains the earlier conflict and approvals.
8. Click **Ask AI → What changed since yesterday?**. The four changes match Updates. Expand **Suggested questions** before each follow-up. **What is due tomorrow?** lists the quiz, Vector warm-up and club preparation. **What should I work on first?** points to the 16:30 lab. Optionally follow **Open Study planner →** from this reply. Stop recording before resetting.

## Framing and recovery

- At 1080p the main column is 1180 CSS pixels wide. Keep a small circular facecam in the lower-left outer gutter, entirely within the leftmost 300 pixels. Lower right also works outside the column. Avoid centered toasts. At 1280 × 720 use a lower-left overlay only on the planner and calendar where the left panel ends above it. Hide it over the briefing, updates, grade inputs or chat if space is tight. Never overlay mobile footage.
- Hold each result still for two seconds. Use the planner’s own Calendar button after acceptance. Return to the top for the main tabs. A 720p view may crop later sessions or the last agenda entries.
- If counts differ, check the clock, days, times and break first. Changing hours requires another preview. A rejected draft leaves the accepted calendar intact. Do not complete a block, save a manual edit, import events or change the day in the canonical take. These deliberately change results.
- **Apply all four changes** is available only before the first change. Individual steps are still available for alternate takes. If you used them early, chose the wrong scenario or reloaded, reset and restart the take. **Reset scenario** in Grade lab clears only the selected grade draft.
- For a separate preservation check, complete the first lab block before applying the changes. Regenerate and accept. The completed block stays in history and 410 minutes of work remain. The demo lets the presenter mark progress without advancing the clock.

## Implementation boundaries

- **Working locally** — grade projections, availability-based scheduling, preview/accept/reject, session edits, completion, assignment snapshot comparisons, unread history, district print labels, calendar files, navigation and reset. Sample state is in memory. Reload discards it. Grade drafts follow the in-memory course and period across navigation and rerenders. A new provider snapshot can replace the live gradebook and start a fresh draft. Demo changes rebase untouched scores while retaining hypothetical edits.
- **Simulated** — Schoology snapshots, PowerSchool records, Outlook events, appointment changes, Word text drafts and OneDrive selections. The assistant uses bounded scripted intents and the current read models. There are no model calls, live subscriptions, school submissions, actual Office documents (except one real, view-only Word file: Michael's half-finished Pendulum lab report, stored in a school OneDrive and linked on the overdue lab; it opens in Word (app or Word for the web) for anyone signed in with a Troy account, and edits save to the same file), delivery services or external writes.
- **Existing live dashboard** — the shared calculator reads a copy of each period and never writes through to a provider. An unchanged refresh retains the draft for the same student and course. A changed gradebook or official grade resets it because some rows lack stable identifiers. Classic stays unchanged. Microsoft permissions, authentication, account storage and APIs are unchanged.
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
| `docs/demo/files.js` | Bounded snapshot preview, selection and duplicate UID filtering. Single events only, up to 100 per file and 128 KiB. Day-only and timed entries use exclusive ends. URLs, attendees and descriptions are ignored. Recurrence, duration-only files and custom timezones are outside this demo subset. Filtered day, week and month exports omit descriptions and use opaque tab-local IDs. Titles are masked by default. Dates and times are still visible. The existing live import/export remains separate. |

The demo runs without the live bootstrap, storage clients, server or authorization code. Its CSP blocks connections, form destinations and non-local scripts. It does share the host origin when served alongside the live app. No origin-level security boundary is implied. Use a separate static origin for stronger hosting isolation. Do not enter real information. The local iCalendar browser bundle and MPL license are copied from the locked `ical.js` package. Update both files from `node_modules/ical.js` when upgrading. The test suite compares the bundle byte for byte.

## Verification

Run `npm ci --ignore-scripts --no-audit --no-fund`, then `npm test` under Node 22.13+ and 24 in UTC, America/Detroit and Asia/Shanghai. The grade and demo tests include inverse math, zero and empty totals, schedule changes, stale previews, deadlines, session validation, masking and deterministic reset. With Playwright installed and CHROMIUM_PATH set, run `python3 test/demo_browser.py`, `python3 test/browser.py` and `python3 test/workspace_browser.py`. To repeat the desktop and touch workflows in Playwright WebKit, install its browser and dependencies and run `TEST_WEBKIT=1 python3 test/demo_browser.py`. This uses WebKit on the test host, not an actual iPhone. The planner test checks viewport bounds before clicking any preview control. The static fixture blocks non-asset requests and traps account storage and network API access. The workspace fixture verifies the live calculator against synthetic data and checks reduced motion. CI also runs isolated container recovery.
