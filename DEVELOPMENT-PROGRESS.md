# Academic Workspace V1 handoff

Work only on `feature/academic-workspace-v1`. Base inspected at `a6df633`. Open a PR to main after testing and reconciling concurrent changes. Do not merge, deploy, change Schoology SSO, or add Microsoft permissions. Use synthetic records.

## Design and integration boundaries

- The live UI is docs/main.html, app.js and the English/Chinese dictionaries. Preserve the teammate's Microsoft Graph handoff, Word creation, OneDrive picker, document links, theme and partial-sync handling. Leave the classic and uploaded demo pages separate.
- Keep existing users, encrypted vault, sessions and links intact. Add a versioned SQLite database under data/ using built-in node:sqlite on maintained Node 22/24. Bind every workspace request to the authenticated account, with revision checks for concurrent devices.
- Keep official snapshots separate from sparse personal changes. Use scoped string identifiers, derive calendar deadlines from assignments, preserve date-only values and reject ambiguous wall times.

## Checkpoints

- Inspected main, storage, routes, dashboard, test suite and CI. No changes on main since branch creation.

## Resume

Start with `git status -sb` and `git log -5 --oneline`. Next implement the authenticated SQLite store and database tests, then shared models and adapters, editing and calendar UI, end-to-end tests, CI and documentation. Push each checkpoint. Before opening the PR run `git fetch origin`, reconcile origin/main, run Node tests in UTC, America/Detroit and Asia/Shanghai and run `CHROMIUM_PATH=/usr/bin/chromium python test/browser.py` with Playwright. Check GitHub Actions on the pushed tip.

## Verification and known issues

No new tests run yet. Existing app stores completion marks per device. No live provider testing or district credentials should be needed.
