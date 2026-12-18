# Public school calendar handoff

PR #4 was squash-merged at `e5b180274c97d187d8c744408f67907fd8c98acc` with the lockfile, clean installation and server-side privacy changes. [Main CI](https://github.com/PQW-6533/student-academic-platform/actions/runs/50405600567) passed. The separate `feature/troy-public-calendars` branch adds [verified public calendars](TROY-CALENDARS.md).

| Commit | Completed work |
| --- | --- |
| `9481741` | Shared SQLite snapshots, public event normalization, district and board classification |
| `45e7f1f` | Both Troy High sources, empty feed handling and source preferences |
| `c403e29` | Calendar switches, attribution, deduplication and read-only details with desktop and mobile tests |
| `29652d5` | Detroit date ranges, grading markers, expiry and deadline independence tests |

Before rollout, review the separate calendar PR and verify the four fixed feeds from the intended hosting network. Check that each source refreshes after six hours and an outage leaves a clearly labeled cached snapshot. No team server change is part of this work.

# Quality of life V2 handoff

See [QOL-V2.md](QOL-V2.md) for the implementation, limits and external test plan. The feature branch is `feature/schoology-qol-v2`, based on `e418a6f`. The V2 merge is complete. The merge instructions below are historical and apply only to V1.

| Commit | Completed work |
| --- | --- |
| `f77de2c` | Personal assignment patches, saved filters, validation and dependency setup |
| `b2bfbbf` and `e22ae88` | Bilingual assignment tools and independent navigation controls |
| `211d9b8` | Authenticated iCalendar adapter and local snapshots |
| `ac56dbd` | Import, selection, export, privacy and browser checks |
| `9793dab` | Time zone, cancellation, selection and deadline round-trip checks |

# Academic Workspace V1 handoff

**Current state** — Final review of [PR #3](https://github.com/PQW-6533/student-academic-platform/pull/3) covers deletion for both sign-in methods, trusted identity resolution, cross-device conflicts, calendar accuracy and Microsoft compatibility. The original base was `a6df633`. The release procedure is a squash merge after successful CI, followed by verification of main CI and the automatic Pages build. The team server and Schoology authorization flow are outside this change.

## Checkpoints

| Commit | Completed work |
| --- | --- |
| `bd51a2e` | Reviewed authentication, storage, teammate's Microsoft work, frontends and CI. Established recovery plan. |
| `5044c61` | Authenticated GET and POST workspace routes, SQLite v1, account isolation, revision checks, linked-record guards and tests. |
| `aa2539c` | Reference model, personal overlays, derived deadlines, event normalization, provider simulations and timezone tests. |
| `40b30b6` | Bilingual editing, archive, duplication, personal completion, cross-device conflicts and browser CI. |
| `4c490a2` | Calendar month, week and day views, event editing, filters, settings and accessible rescheduling. |
| `c92dde8` | Separated provider projection, retained date-only Schoology values, consolidated partial-sync warnings and tested outage behavior. |
| `8c05090` | Fixed unreadable root-owned source in the non-root image and added a Docker SQLite restore drill to CI. |

The final review adds server-selected deletion confirmation in both dashboards, checks ownership on imported references and protects against late Microsoft responses. No accounts are automatically joined. See the account continuity section in the technical guide.
A CI run caught the classic login grid overriding the hidden state while signed in. A dedicated assertion reproduced the failure locally. The grid now only applies when visible, and the deletion test waits for a successful DELETE response before verifying sign-out.

The README and [technical guide](ACADEMIC-WORKSPACE.md) describe controls, storage, backup, capability contracts, future integration procedures and limitations. Only the current dashboard at `docs/main.html` hosts the new workspace. The classic page still shows Schoology and respects date-only deadlines. The uploaded demo is independent.

## Decisions and known limits

- Keep the teammate's Microsoft Graph handoff, OneDrive picker, Word creation, encrypted sessions, account files and document links in their existing stores. Use built-in SQLite for personal fields only. Require maintained Node 22.13+ or 24.
- Keep official data in the latest summary, with sparse overrides in a separate owner scope. Old device-only progress marks are untouched and are not imported. Personal edits never submit work. Reopening or refreshing fetches changes from another device. Concurrent stale saves fail with HTTP 409.
- Use plain dates or instants with explicit zones. Calendar deadlines derive from assignments. Conflicting personal and official dates stay visible. Ambiguous local times require another time. Recurrence is represented without rule expansion. Outlook and Google are synthetic examples only.
- Workspace data needs protected storage and encrypted backups. The application does not encrypt academic notes. Docker uses a single persistent volume. Test with synthetic data only. No live account credentials are needed.

## Verification and resumption

1. Run `git status -sb`, `git fetch origin` and `gh pr view 3`. Check the PR state before switching branches. For an open PR reconcile any new main commits with the feature branch. After a squash merge use the resulting main commit as the baseline. Preserve local work.
2. Run the loop below once on Node 22 and once on Node 24, then both Playwright scripts with Python Playwright 1.56.0 and Chromium. Set `CHROMIUM_PATH` to the installed executable if necessary. Run the Docker check from the checkout root.

   ```sh
   for zone in UTC America/Detroit Asia/Shanghai
   do
     TZ="$zone" npm test || exit 1
   done
   python test/browser.py
   python test/workspace_browser.py
   sh scripts/check-workspace-container.sh
   ```

   Local results on Node 22.24.0 and 24.22.3 were 124 passes, zero failures and zero skips per configuration. Both browser suites passed at 1280 and 390 pixels. The network-disabled Docker drill passed under UID 1000 on Node 22.24.0, including backup, integrity and foreign key checks, owner isolation and a post-restore update.

3. Inspect `gh pr checks 3` and `gh run list --branch main`. Verify the workflows against the actual PR and squash commit SHAs. Never repeat a completed merge.
4. Before any future deployment, separately validate a complete volume restoration in an isolated environment, approved district examples, physical mobile and keyboard interaction, data retention and administrator approvals. Do not use live student records in fixtures or CI.
