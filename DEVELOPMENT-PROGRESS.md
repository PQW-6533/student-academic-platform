# Academic Workspace V1 handoff

Work only on `feature/academic-workspace-v1`. Base inspected at `a6df633`. Open a PR to main after testing and reconciling concurrent changes. Do not merge, deploy, change Schoology SSO, or add Microsoft permissions. Use synthetic records.

## Design and integration boundaries

- The live UI is docs/main.html, app.js and the English/Chinese dictionaries. Preserve the teammate's Microsoft Graph handoff, Word creation, OneDrive picker, document links, theme and partial-sync handling. Leave the classic and uploaded demo pages separate.
- Keep existing users, encrypted vault, sessions and links intact. Add a versioned SQLite database under data/ using built-in node:sqlite on maintained Node 22/24. Bind every workspace request to the authenticated account, with revision checks for concurrent devices.
- Keep official snapshots separate from sparse personal changes. Use scoped string identifiers, derive calendar deadlines from assignments, preserve date-only values and reject ambiguous wall times.

## Checkpoints
- The local Node 22 Alpine drill initially found unreadable root-owned source under a restrictive host umask. Fixed runtime permissions and validated anonymous-volume SQLite backup and recovery as UID 1000. Reproduce with sh scripts/check-workspace-container.sh.
- Reviewed dashboard and calendar screenshots, removed duplicate banners, preserved plain Schoology due dates, and isolated the current summary mapping from the provider-neutral project() function. Date, overlay and dashboard unit tests pass. All 115 tests passed across all six local matrix jobs. Both browser suites passed at both widths, including simulated upstream outage.
- Built month, week and day views plus settings, event editing, filters, rescheduling and incomplete coverage warnings. Playwright workspace suite passed navigation and editing on desktop and mobile, using a Shanghai client with Detroit deadlines.
- Integrated assignment and course editing, progress, archives and sparse resets into the dashboard. Node 24 passed 16 dashboard tests. Both browser suites passed at 1280 and 390 pixels including the SQLite-backed two-session scenario. Run both test/browser.py and test/workspace_browser.py.
- Added docs/academic.js with stable references, overlay projection, derived deadlines, scoped event changes and timezone conversions. Four model tests passed on both Node 22 and 24, including synthetic adapters in examples/calendar-fixtures.js.
- Added GET and POST /api/me/workspace, owner-scoped revisions, validated SQLite schema v1, deletion guards and account cleanup. Use maintained Node 22.13+ or 24.

- Inspected main, storage, routes, dashboard, test suite and CI. No changes on main since branch creation.

## Resume

Start with `git status -sb` and `git log -5 --oneline`. Next finish documentation and verify GitHub Actions. Push each checkpoint. Before opening the PR run `git fetch origin`, reconcile origin/main, run Node tests in UTC, America/Detroit and Asia/Shanghai and run `CHROMIUM_PATH=/usr/bin/chromium python test/browser.py` with Playwright. Check GitHub Actions on the pushed tip.

## Verification and known issues

Node 24 passed 5 database tests and 26 server tests. Old device-only marks are left untouched. New marks save to the authenticated workspace. No live provider testing or district credentials should be needed.
