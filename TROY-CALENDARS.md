# Public Troy calendars

In **Calendar**, use **Public school calendars** to choose which sources appear. Choices are saved with the signed-in workspace's preferences. The source dropdown can isolate one enabled calendar. Open a school entry to see its title, Detroit school date or time, attribution and last successful sync. A published date range describes the events received, without guaranteeing coverage of every date in between.

School entries are read-only. They do not change Schoology, personal deadlines, completion status or file snapshots. The existing export dialog continues to export personal entries and assignment deadlines. Use the official feeds below to subscribe to live school events.

## Verified subscriptions

All five URLs returned HTTP 200 with text/calendar without authentication. These results describe a single observation. The publishers control the rolling windows. Dates are inclusive in America/Detroit, accounting for exclusive iCalendar all-day ends.

| Calendar | VEVENTs | Observed dates | Scope and default |
| --- | ---: | --- | --- |
| [TSD District-Wide Calendar, ID 1](https://www.troy.k12.mi.us/fs/calendar-manager/events.ics?calendar_ids=1) | 77 | 2026-11-19 through 2027-11-26 | On. Breaks, holidays, no-school days, half days, grading dates and district activities |
| [Board of Education Calendar, ID 19](https://www.troy.k12.mi.us/fs/calendar-manager/events.ics?calendar_ids=19) | 4 | 2026-12-01 through 2027-01-19 | Off. Two workshops and two board meetings, all also on the district calendar |
| [THS Calendar, ID 45](https://www.troycolts.org/fs/calendar-manager/events.ics?calendar_ids=45) | 0 | No published events | On. The school calendar returned a valid named empty feed |
| [Troy High Google Calendar - iCal, ID 33](https://www.troycolts.org/fs/calendar-manager/events.ics?calendar_ids=33) | 6 | 2024-03-13 through 2026-12-15 | On. School activities including concerts, Model UN and a PTO meeting. Includes a recurring series |
| [School site copy of ID 1](https://www.troycolts.org/fs/calendar-manager/events.ics?calendar_ids=1) | 77 | Same as district | Duplicate. All 77 UIDs, titles, start and end values matched. Only the district URL is polled |

See the [district comparison](https://github.com/PQW-6533/student-academic-platform/actions/runs/50406068105), [school comparison](https://github.com/PQW-6533/student-academic-platform/actions/runs/50406484436) and [live adapter check](https://github.com/PQW-6533/student-academic-platform/actions/runs/50406679383). The landing pages presented security checks to automation. The verified subscriptions are public. These one-time checks are separate from offline CI.

## Synchronization and failure handling

- The server calls `startPublicCalendars()` at startup. It checks which feeds are due each minute. Each feed gets at most one request per six hours, including after failures or restarts. Reading the shared snapshot never triggers an upstream request. The server sends no student identifiers, tokens or cookies.
- Each source has a fixed HTTPS URL, expected X-WR-CALNAME, official page, color and visibility default. The adapter rejects redirects, non-calendar responses and invalid documents. Downloads have a 10-second timeout, a 2 MiB streamed limit and a 1,500-event limit. Personal imports retain their smaller limits.
- `lib/public-calendar.js` uses `lib/ical.js` and `Academic.applyChanges`. UID and recurrence identity determine duplicates. Sequence and modification time break ties. A successful full snapshot replaces the old source atomically. Omitted and cancelled records disappear. Conditional HTTP requests use ETag or Last-Modified when available. The change digest ignores regenerated timestamps and ordering.
- The shared cache uses the `public-calendars-v1` collection in the existing `data/app.sqlite` records table. It stores no student account data. A failed request, challenge, malformed response or unexpected empty replacement preserves prior rows with an incomplete-data warning. A validated empty subscription counts as a successful sync and displays “No published events.” An explicit cancellation can remove the last event. A feed that unexpectedly drops from populated to zero components retains its prior entries as stale. Stale entries cannot establish attendance status. Unexpanded recurrence is marked as partial.
- `Academic.publicEntries` groups related public feeds by UID and recurrence identity while keeping attribution. The board switch controls board entries even when republished by the district. Visibility choices are account-isolated in `workspace.sqlite`. A course filter excludes school-wide events with no course association.

## Labels on the calendar

The calendar marks no-school days, half days and grading dates. `docs/school-days.js` holds them from the district's printed [2026–2030 Calendar-at-a-Glance](https://resources.finalsite.net/images/v1787659232/troyk12mius/ffhur54paz2vx5kf4ium/2026-2030TSDCompactScheduleContactInfoCalendar.pdf) (revision 06.29.26), because the live feed covers about one year. Both the dashboard and the API call `SchoolDays.resolve` with normalized public events. Event date ranges describe observed entries only. Gaps, stale feeds, partial feeds and cancellations cannot remove printed holidays or grading dates. Labels follow the Troy School District checkbox. When the district prints a new revision, update the table and its link.

## School-day interface

`GET /api/public/calendar` returns cached feeds and health metadata. `GET /api/public/school-day?date=2026-12-22` and `publicCalendar.day(date)` return a Detroit civil date, status, source evidence, markers, completeness and conflict flags. Neither endpoint requires student credentials or accepts a provider URL.

The calendar’s `complete` flag covers all four sources. The school-day `complete` flag covers only the district and THS calendars, which can establish attendance. Both flags require fresh data without unexpanded recurrence in the relevant feeds. A successful sync alone says nothing about whether school is in session on a given date.

The school-day response includes the publication URL, revision and term boundaries, `inPublishedTerm`, printed effect (`published`), per-source `coverage` with freshness and sync times, and dated evidence. A printed exception remains usable even if `complete` is false. Neither `complete` nor term membership implies a normal school day. Calendar filters affect presentation only.

Fresh explicit all-day notices can add a closure or half day. A disagreement yields `conflict: true` and `status: "unknown"` while retaining the evidence. An exception is a district revision explicitly titled “Revised schedule” or “Schedule change” followed by a colon or dash and an already recognized attendance label. It requires CONFIRMED status, positive SEQUENCE, a LAST-MODIFIED date in Detroit later than the print revision, a fresh non-partial district snapshot and no competing live effect. This is a conservative acceptance rule tested with synthetic events. The district is not known to consistently publish revisions in this format. A regenerated DTSTAMP, an ordinary edit or a cancelled UID cannot prove that classes resumed. Update the published table for confirmed changes outside these rules.

 The classifier recognizes district PK-12 exam days, staff development days, holiday breaks and grading boundaries. A holiday name alone does not establish closure. Preschool-only events, tentative dates, community activities and board meetings cannot establish a high school closure. Missing or conflicting evidence yields `unknown`. Never interpret this as a regular teaching day. Consumers should inspect evidence and coverage before proposing any plan.

Emergency changes and snow days are outside scope. Follow district email and automated phone announcements. There is no weather inference, mail access, automatic rescheduling or provider write. Series expansion and arbitrary embedded timezones remain future work.

## Verification

Run `npm ci --ignore-scripts` and `npm test` with Node 22 and 24 in UTC, America/Detroit and Asia/Shanghai. Run both Playwright suites and `sh scripts/check-workspace-container.sh`. The [implementation checks](https://github.com/PQW-6533/student-academic-platform/actions/runs/50407101183) passed 167 tests per configuration, both browser widths and Docker recovery. Tests use synthetic responses and a temporary SQLite cache. To add a source, verify its subscription and scope first, then update the fixed registry, preference allowlist, translations and tests.
