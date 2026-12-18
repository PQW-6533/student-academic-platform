# Academic Workspace V1

## Data flow and ownership

1. The authenticated server reads the current Schoology account and produces its existing summary. `lib/schoology-model.js` interprets provider-specific grades, exceptions and dates. The separate workspace endpoint reads personal data without contacting Schoology.
2. `Academic.merge` in `docs/academic.js` translates that summary into records for `Academic.project(records, snapshot)`. Other academic adapters can supply those records directly. Each has `kind`, `ref`, `sync` and `original`. Keep the normalized official snapshot in memory for that sync. Do not copy credential-bearing responses or full histories into personal storage.
3. `project` overlays the saved fields and adds manual rows. `shape` in `docs/app.js` adds legacy rendering and submission identifiers. `docs/workspace.js` edits the personal fields. `docs/calendar.js` renders normalized events. Changing a field rebuilds these views from the original snapshot and saved workspace.
4. A refresh can change official information while leaving an override intact. A missing provider row leaves its overrides dormant. If it returns with the same scoped identity the changes apply again. An unavailable external course reference stays selectable so editing notes during a partial sync cannot unlink work.

`Academic.reference(provider, account, kind, externalId, parent)` builds an opaque key from a JSON array of strings in the order provider, account, kind, parent, external ID. The `ext:` prefix separates this namespace from `local:` UUIDs. The Schoology adapter supplies the section as assignment parent. Duplicated assignment IDs across sections remain distinct. The account in the reference identifies an external source, and grants no authority to access another workspace. Each adapter must scope IDs to its collection, including calendar or tenant where relevant. Do not use titles, addresses or credentials as keys.

| Entity | Contract |
| --- | --- |
| Course | `title`, description, color, order, importance, notes, target, estimate and archived. Official grade, current status and gradebook remain separate. Only active, current, numerically graded official courses enter the average. |
| Assignment | Title, description, course key, type, start, deadline, priority, difficulty, estimated and remaining minutes, completed, notes, ordered subtasks and archived. Personal tasks, exams and projects use assignment types. |
| Subtask | Inline `{title, done}` within the assignment transaction. Duplication resets checklist progress, archive and personal completion and produces an independent manual item. |
| Override | Sparse `fields` keyed by the imported reference. Omission inherits the refreshed value. Explicit `null` clears a nullable field. Reset drops a field. Restore deletes only the overlay. |
| Preferences | Singleton `preferences` with month, week or day default view, IANA timezone and Sunday or Monday week start. Language and theme keep their existing browser settings. |
| Personal event | Title, description, type, course and assignment keys, start, exclusive end, all-day flag, timezone, color and completion. Types include event, study, exam and project. |

`manual`, `provider`, `original` and `overrides` identify provenance. Target grade is a goal. Grade estimates and estimated minutes are personal estimates. A missing grade or deadline stays unknown. A zero grade is valid. `completed` is personal. The dashboard still honors Missing, Incomplete, Excused, graded work and verified submissions. Inspect `submission` for provider evidence. A mark, duplicate, archive or edit never invokes submission, document creation or a provider write. Existing explicit dropbox and Microsoft document actions use the original section and assignment IDs. Personal assignments have no dropbox or provider document identity.

## Account continuity and deletion

`lib/account.js` resolves a verified provider subject and a separate private owner on the server. Manual sign-in uses the UID checked against Schoology at registration. OAuth uses the reserved `schoology:<uid>` principal issued by the existing callback after its identity check. Malformed or mismatched principal types fail closed. Provider requests that check identity must match that UID. The API rejects imported references outside the signed-in subject. Neither a requested username nor a client-supplied owner, UID or email can select a workspace.

The single Schoology installation retains both V1 owner hashes so upgrades preserve data. Reconnecting the same username and verified UID or returning with the same OAuth principal reopens that sign-in’s workspace. A shared provider subject allows consistent identity checks and submission locking. It does not link logins. Distinct local usernames and OAuth remain independent even when their UIDs match.

For future SSO continuity, require proof of both signed-in accounts, the same provider and verified UID within a trusted installation, and explicit consent. Include an issuer or tenant in the subject before supporting multiple installations. Preview collisions, require a resolution for any nonempty destination and migrate references transactionally under a stable internal account ID. Coordinate document links and account deletion semantics before enabling that migration. Never match on display name, email, URL parameters or browser storage. V1 has no account-link endpoint.

Both dashboards fetch the confirmation method from `GET /api/me/account`. `DELETE /api/me` rechecks the active bearer session after reading the request. Password users must pass their site password. OAuth users must type `DELETE`. This confirmation prevents accidental deletion and is not a second authentication factor. Deletion works during a Schoology outage. It removes the local owner graph and document links, revokes all sessions for that login, clears cached data and pending Microsoft handoffs, and removes a local account and key if present. Asynchronous document operations recheck the session before saving. The site leaves upstream records, provider grants and files intact.

## Persistence and recovery

`lib/workspace.js` lazily creates `data/workspace.sqlite` with owner-only file permissions on a local filesystem. Docker already mounts `/app/data`. Use one server process on a durable volume. Keep account metadata, password hashes, encrypted credentials, session-sealed tokens and Microsoft document links in their current stores. No migration or startup deletion occurs. Application access control and file permissions protect workspace data. SQLite contents are **not encrypted at rest** by the application. Use an encrypted volume and encrypted backups with restricted access. Do not log request bodies or publish the database.

| Schema v1 | Purpose |
| --- | --- |
| `owners(owner,version)` | SHA-256 of the server-derived username and stable identity tuple, plus a monotonically increasing workspace revision. The session identity supplies the scope for Schoology sign-in. |
| `items(owner,id,kind,fields,modified,local_course,local_assignment)` | Strict SQLite table keyed by owner and ID. Validated JSON fields, server modification time in milliseconds and owner-qualified foreign keys for local references. Indexed by owner plus kind, course and assignment. |
| `PRAGMA user_version` | Version 1 initializes only in an empty database. Unsupported versions stop initialization. Add later migrations inside the initialization transaction and change the version only after success. |

GET returns `{version,items}`. POST takes that version, a kind, an operation and the relevant ID and fields. `create` issues a UUID. `save` replaces the manual fields or the entire sparse override map. `delete` applies to local items. `reset` removes an imported overlay. A successful write returns the snapshot plus `changed`. Client-provided owner fields never select the account. Both routes use the existing bearer session and the server checks it again after reading a POST body.

`BEGIN IMMEDIATE` serializes the version check, validation, reference checks, mutation and revision increment. A failed change rolls back. HTTP 409 `stale` prevents lost updates across devices, including edits to different items from the same old snapshot. HTTP 409 `linked` prevents deleting referenced personal courses or assignments. Archiving a course keeps its assignments visible and associated. External references are scoped identifiers because the corresponding records may be absent on a partial sync. Explicit account deletion removes its workspace by owner cascade. Logout preserves it. There is no live push or offline write queue.

### Backup and restore drill

1. Stop writers for a consistent backup across the SQLite and file stores. Snapshot the entire mounted data directory including credential files, permissions and any SQLite journal files into a new, access-controlled encrypted backup. Record the code revision and schema version. Never copy a live SQLite file alone. SQLite's online backup API can create a database-only snapshot when a coordinated backup is unnecessary.
2. Restore into a **new isolated directory** first. Retain the prior directory for rollback. Check file ownership for the container user (UID 1000) and permission mode 0600 for the database. Run these read-only checks on a clean copy with SQLite CLI or an equivalent SQLite connection.

   `sqlite3 -readonly workspace.sqlite 'PRAGMA user_version; PRAGMA integrity_check; PRAGMA foreign_key_check;'`

   Expect version 1, `ok` and zero foreign key violations. Stop on unexpected results. Run the same checks on `app.sqlite` (accounts, encrypted keys, sessions and document links; also version 1). It runs in WAL mode, so `app.sqlite-wal` belongs to it: include that file in a stopped copy, or use the online backup API. `scripts/check-account-recovery.mjs` rehearses this restore with synthetic accounts. Reconcile any accounts removed since the backup and invalidate restored sessions before reconnecting clients.
3. Validate the restored database with the matching code in isolation. Use authorized test accounts to check linked records, isolation and a fresh write after reopening. Switch the volume only during a separately approved maintenance window. Keep the prior copy until verification completes. A mismatched account file and workspace can orphan records. Account deletion spans multiple existing stores and is not one cross-file transaction.

## Calendar and provider contract

`Academic.calendar(model, externalEvents)` projects a deadline for each dated, visible assignment. Deadlines have `endAt: null`. A changed personal deadline generates two labeled projections referencing one assignment. Clearing a personal date still preserves the official deadline in the calendar. Undated items remain on the assignment list. An event's own color takes precedence over its course color.

Normalized events have an internal `id`, `kind`, `type`, provider, account, external ID, title, description, start and end, timezone, all-day and date-only flags, optional course and assignment keys, color, completion, recurrence, exceptions, sync metadata, modified time and capabilities. Manual records use local IDs and have no external account. `edit` permits local event edits. `customize` permits personal overlays on imported coursework. `writeExternal` is false throughout V1.

Timed values are integer Unix milliseconds. An IANA zone controls display. Event editing uses the event's original zone. Assignment entry follows America/Detroit. Enter a time to specify an instant. An omitted time preserves a plain `YYYY-MM-DD`. Date-only and all-day values keep their date across zones. Event ends are exclusive, so an all-day Monday event ends on Tuesday. Sorting and overdue checks use the last millisecond of the Detroit school day for plain deadlines. This handles 23-hour and 25-hour days. Round-trip validation rejects skipped or repeated local times. Explicit provider offsets identify an instant. Partial deadline or assignment coverage produces a calendar warning.

### Adding a calendar adapter

The runnable [synthetic Outlook and Google adapters](examples/calendar-fixtures.js) implement only `capabilities` and asynchronous `read()`. The [model tests](test/academic.test.js) feed their returned arrays into `Academic.applyChanges(previous, changes)`. Production adapters should expose an authenticated read operation scoped to a linked account and calendar, with an optional cursor and cancellation signal. A service wrapper must handle cursor persistence and report completeness to the UI.

1. Obtain administrator approval and least-privilege read access first. Keep authentication, token refresh, pagination, wire formats, throttling and bounded retry logic in the server adapter. Never expose credentials or opaque continuation URLs to the UI. Current Microsoft file permissions grant no calendar feature here.
2. For Outlook, request the approved Graph calendar read scope, enumerate calendars and read a fixed calendar view. Translate Graph zones to IANA, preserve offset information and all-day boundaries, and follow next links. For incremental reads retain the delta link for that same account, calendar and date window. Map removed records to tombstones.
3. For Google, obtain approved read-only Calendar access. Read each selected calendar's events with consistent parameters. Distinguish `date` from `dateTime` and preserve exclusive ends. Consume page tokens before saving the next sync token. Handle cancellations and recover an invalid token through a full read. Never infer deletion from a failed page.
4. Emit normalized changes in cursor order. Include a safe original snapshot, provider revision and sync time. Use a stable original occurrence identity for moved instances. Replayed IDs replace the same event. A scoped `deleted: true` tombstone removes only its matching event. Commit the cursor and changes together only after a complete read. Keep old values and report partial coverage on failure.
5. Preserve recurrence rules and exceptions. A future adapter can return expanded occurrences in the requested window. Compare upstream revisions or ETags before accepting conflicting changes. A future write requires a separate capability, approved scope, explicit student action and a conditional provider write. Never promote a personal override into an automatic upstream change.

| Status | Functionality |
| --- | --- |
| Implemented | Schoology coursework, personal records, calendar views, preferences, deadline projections, local validation and optimistic concurrency |
| Simulated | Coexisting Outlook and Google events, cursor-ordered replay, scoped deletion, recurring event metadata and exceptions |
| Reserved | Live calendar authentication, durable cursor storage, recurrence expansion, external writes and conflict resolution, PowerSchool and other providers |

Future reminder delivery and calendar export can consume normalized event IDs and timestamps. Availability and conflict checks should use time intervals and explicit student preferences. A deadline has no occupied duration. Future study planning can propose separate study events linked to assignments using workload and availability. Require student approval before saving proposals. V1 adds no AI service.

## Verification and next steps

Local validation passed 124 Node tests per configuration on 22.24.0 and 24.22.3 in UTC, America/Detroit and Asia/Shanghai. Both Playwright suites passed at widths 1280 and 390. Tests use synthetic records, including a browser in Asia/Shanghai with Detroit deadlines, two sessions, a provider outage and SQLite reopen. The network-disabled Docker drill in `scripts/check-workspace-container.sh` also passed under UID 1000 on Node 22.24.0. It uses a disposable volume and tests account, encrypted key, session and link recovery, then SQLite backup, restoration, integrity, foreign keys, isolation and a subsequent write. GitHub Actions repeats the Node matrix, both browser suites and this drill on pushes and pull requests.

Before any deployment, verify a coordinated full-volume backup and recovery for all stores, real touch and keyboard interaction, and sanitized district examples of submission status, ambiguous deadlines and partial course access. Review privacy, retention and deletion practices with the team. Coordinate any new Microsoft scope or shared store changes with the integration developer. Live provider authorization, district validation and production rollout are outside this change.
