# Assignment tools and calendar files

The feature branch `feature/schoology-qol-v2` starts from `e418a6f` and includes the post-Workspace V1 fixes from `5f50ddc`. The new controls are on the main dashboard. Classic retains its existing feature set. This change requires a matching frontend and server. Use `npm install --ignore-scripts` before running the server or tests. The Docker build installs the pinned `ical.js` dependency.

## Assignments

Use the assignment list to sort by deadline, priority, course, difficulty, workload or completion. Pins stay first in either direction. Remaining minutes take precedence over the original estimate. Missing estimates and deadlines sort last when explicitly sorting by those fields.

Combine status, course, text search, priority, difficulty, pin status and sort options. **Save filter** names a preset. Choose it from **Saved filters** on any device after refreshing. A saved day refers to that specific date. Up to 50 presets are stored per workspace. Clear filters to return to the full list.

**Select visible** selects only the rendered rows. Load more first to include additional pages. Hidden rows leave the selection when filters change. Apply personal completion, priority, pinning or archiving to the selected work. Archived items can be recovered from the existing archive. A personal completion flag does not submit an assignment. Verified, graded, excused, missing and incomplete provider statuses still control official progress.

The server validates an allowlist of bulk fields, checks each imported key against the authenticated subject, and commits the entire selection as one SQLite transaction and one workspace version. Stale writes require a refresh. Named filters merge with calendar settings in the existing preferences row. No schema migration, identity change or provider write is needed.

## Calendar files

- Choose **Import .ics** and a UTF-8 file. The authenticated server parses the preview without writing it. Check the entries you want and confirm. The server reparses the file and applies the selection atomically against the preview version. An upload sends the entire file to this app's server. Only selected, normalized snapshots persist.
- The **File snapshot** source identifies local copies. Click an entry to edit or delete it. No provider API, OAuth grant or remote update is involved. A later file with the same UID and original recurrence ID is treated as a duplicate, preserving local edits. Delete a snapshot first to replace it.
- Choose **Export .ics**, then select a course, entry type, inclusive date range and individual entries. The course defaults to the current course filter. Review the checked rows before downloading. Overlapping events are exported in full. Official and personal deadlines are separate point events with distinct IDs and categories. Date-only deadlines use DATE without an invented time.
- Descriptions and personal assignment notes are opt-in. Imported UIDs sometimes contain email addresses. The title privacy option substitutes a generic busy label, hides details and uses opaque owner-scoped IDs for imported series. Times and recurrence remain visible. Keep downloaded files private.
- Both directions have a 512 KiB and 200-event limit per file. The parser limits nesting, lines, recurrence dates and text sizes. Alarms, URL fields, embedded attachments, HTML alternatives, attendee lists and organizers are discarded. Plain-text descriptions can still contain sensitive text or links. The dashboard escapes text and never follows these links.

## Data contract and limits

`lib/ical.js` adapts iCalendar 2.0 VEVENT components to workspace event fields. Server-owned `fields.ical` holds the UID, occurrence identity, import time, original all-day type and allowlisted recurrence/status properties. An ordinary workspace save cannot set this metadata. Account deletion includes snapshots and presets. The browser projects the same normalized calendar model used for personal events and derived deadlines. Future live Outlook and Google adapters should keep using `Academic.reference` and `Academic.applyChanges` with their authenticated provider account, change cursor and tombstones. Do not infer live account links from an ICS UID.

- Timed events use absolute instants. Export uses UTC for standalone instants and an extension to retain the original zone. Recurring wall times use TZID. All-day dates keep exclusive ends. Timed entries without an end stay points. A file-level X-WR-TIMEZONE or the display zone supplies the default for floating times. Repeated local hours use the first occurrence on import. Nonexistent times are rejected.
- Supported zones include runtime IANA names and common Outlook Windows aliases. Arbitrary embedded VTIMEZONE definitions are not evaluated or generated. Unknown zones fail validation. Clients requiring embedded definitions need separate interoperability testing.
- RRULE, EXDATE, date or date-time RDATE, RECURRENCE-ID and cancellation status are retained. The calendar shows the series anchor and explicit exception components. It does not expand every occurrence. Date filters match those components, so exporting a series anchor can include repetitions outside the selected interval. Select detached exceptions along with their series. Changing the all-day type on a recurring snapshot is unsupported. RDATE periods and invitation processing are outside this file adapter.
- Native event IDs are opaque and stable per owner. Duplicate checks include stored snapshots, native events and the first 1,000 visible derived deadline keys supplied by the dashboard. A privacy-masked export changes imported series identities, so a masked copy can import as a new series.

## Checkpoints and follow-up

1. Server-side bulk fields and saved presets, followed by the bilingual assignment controls and card navigation fix.
2. Bounded file adapter, transactional storage and authenticated route, followed by bilingual preview and export dialogs.
3. Browser checks for desktop and mobile, stale exports, fall-back time handling, cancellation and self-import regression coverage.

Run `npm test` on Node 22 and 24 with TZ set to UTC, America/Detroit and Asia/Shanghai. Run `python test/browser.py` and `python test/workspace_browser.py` with Playwright Chromium and `sh scripts/check-workspace-container.sh` for Docker recovery. GitHub Actions runs all four jobs. [The full implementation run](https://github.com/PQW-6533/student-academic-platform/actions/runs/50403191148) passed 157 tests in each of six runtime and time zone combinations, both Chromium widths (1280 and 390 pixels) and Docker recovery. Tests use synthetic records and simulated provider responses.

Before release, round-trip synthetic files in real Google Calendar, Outlook and Apple Calendar clients. Check recurring meetings through DST, detached cancellations, multilingual text, exclusive all-day ends, deadline categories and privacy masking. Future work can add bounded recurrence expansion, more vendor zone mappings and embedded time zone definitions. No production deployment or live provider testing is part of this branch.
