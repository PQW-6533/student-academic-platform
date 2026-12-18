# Schoology quality of life V2

Branch `feature/schoology-qol-v2` starts at `e418a6f` with the integration fixes from `5f50ddc`. Keep the permanent course customization control, material coverage warnings, identity protections and 60-day idle policy. No deployment, merge, SSO changes or new external provider permissions.

## Progress

- Verified the base and inspected the dashboard, normalized model, workspace validation and CI.
- Next implement sorting, saved filters, pinning and atomic personal changes. Then implement bounded iCalendar preview, snapshot storage and export. Add regression coverage, check CI and open a PR.
- Resume from the branch tip. Run the existing Node matrix, Chromium suites and Docker recovery job. Use synthetic data only.

- Implemented server-side assignment patches and saved filter validation. Calendar preferences merge independently. Added ical.js as a pinned runtime dependency. Next wire controls, calendar file handling and browser tests.

- Added bilingual assignment sorting, named filters, pinning and bulk controls. Server checkpoint passed all four CI jobs. Next implement file interoperability and verify the full suite.

- Added the calendar file API, snapshot metadata and parser/route tests. Next connect the preview and export dialogs, verify browser controls and review CI results.

- Connected bilingual import and export dialogs with privacy controls. Next verify both Chromium layouts, fix failures and document the supported file subset.
