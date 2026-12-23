# student-academic-platform
Academic management platform for Troy School District students

One page that shows a student's work from every school site, so nobody has to jump between them. Schoology is connected first; more sites (College Board, etc.) come later.

**Student Sign-in** opens the live application at <https://zimaos-1.tail78c82d.ts.net/main.html>.
Not an official Troy School District or Schoology site.

See [versions, update checks and rollback](VERSIONS.md) for the running application and independent static demo builds.

## Competition Demo V1.2 (local rehearsal)

Open [the demo page](docs/demo.html) from a static server rooted at `docs/`, or choose **Explore the demo** on the main sign-in page. The [bilingual landing page](https://pqw-6533.github.io/student-academic-platform/) links to the [static demo](https://pqw-6533.github.io/student-academic-platform/demo.html) and the separate live application. No registration, provider configuration or API server is needed. All scenario data, documents and AI responses are synthetic. Reset or reload to start again.

Use the [local rehearsal instructions](COMPETITION-DEMO.md), [shot list](VIDEO-RECORDING-GUIDE.md) and [architecture reference](VIDEO-ARCHITECTURE.md). The public site may still serve an earlier release. Open **Courses → choose a course → What-if grade calculator** to compare the official period grade, modeled baseline and hypothetical result. See the [grading policy guide and verification checklist](GRADE-CALCULATOR.md) before interpreting estimates.

## Features

- **Overview:** average grade, to-do count, past-14-days completion and next due; a 7-day due chart; grades by course; upcoming and recent assignments.
- **Assignments:** every assignment as a card with filters (Upcoming, Next 48 h, Past 14 days, Missing, Done, All), course chips, search, grid/list view. Tap a card for details, score, description, **Open in Schoology** and **Turn in**. The circle saves personal completion across devices. Only **Turn in** sends work to Schoology.
- **English / 中文** button and light / dark / match-system themes (remembered per device).
- **Courses:** each course is a folder showing its grade and points (earned / possible, excused items left out). Open one for its **Assignments**, **Files & materials** (the course's Schoology folders: files, links, pages, assignments) and **Grades**. It opens on **Files & materials**. Tapping a file downloads it straight from Schoology's file server through a temporary signed link (the key stays on our server); the few files Schoology refuses (403) open on its own page instead. An assignment also lists the teacher's attachments and the files the student turned in. **Account → My Schoology resources** lists your Resources and your groups' shared collections.
- **Courses / grades** shows overall grades, grading periods, category averages, individual scores, exceptions and teacher comments. After a schedule change, a previous gradebook can appear under a uniquely matching current course without its own gradebook. An assignment can inherit a grade from past sections only when all copies agree. The overview averages numeric current course grades without weighting.
- **Turn in homework:** assignments with an open Schoology dropbox get a **Turn in** button: upload files (up to 25 MB each) or type an answer; it goes straight to the teacher's Schoology dropbox.
- **Documents on assignments:** each Schoology assignment has a **Documents** list. **Paste a link** works for anything (Word, Notability, Google Docs...). With Microsoft connected: **Create Word document** (makes `School/<course>/<assignment>.docx` in the student's OneDrive, with the title on top, and opens it in Word) and **Pick from OneDrive** (browse or search). The site saves which document belongs to which assignment, and OneDrive files are kept by their ID, so renaming or moving them doesn't break the link.
- **Stays signed in** on each device until 60 days pass without a visit.
- **?** button: how to link Schoology, how to turn in homework, and safety notes.

## Public school calendars

The unified calendar includes read-only Troy district and Troy High School events. Choose sources under **Public school calendars**. Board meetings are off by default. The server checks the official feeds every six hours. School notices never move assignment deadlines. Use district email and phone announcements for emergency changes.

See [verified calendars, synchronization and school-day data](TROY-CALENDARS.md).

## Academic Workspace V1

On the main dashboard, use **+ Assignment** or **+ Course** for personal work. Open a card to edit, duplicate an assignment, or customize an imported record. **Reset** removes one override when saved. **Restore originals** clears all personal fields on that item, including notes. **Archived** lets you reopen hidden items and clear their archive checkbox. Reassign linked work before deleting a personal course.

Open **Calendar** for month, week and day views. Select a day in the month to list its entries below, add a personal event or study session, or open an assignment and change its personal deadline. Conflicting deadlines appear together. All-day events end on the first day outside the event. Use **Calendar settings** for the display timezone, first weekday and default view.

Personal work persists in `data/workspace.sqlite`. Refresh another device to pick up changes. If edits conflict, copy the unsaved text, refresh and review the latest version. Previously saved device-only checks stay in their original browser storage and are not imported.

See [architecture, provider contracts and recovery](ACADEMIC-WORKSPACE.md) and [development handoff](DEVELOPMENT-PROGRESS.md). The classic page remains a Schoology view.

## Deleting site data

Choose **Account → Delete site data** or **Delete site data** on the classic dashboard. Check the account shown in the confirmation dialog. If you used a personal API key, enter your site password. If you signed in with Schoology, type `DELETE`. Deletion removes this sign-in’s workspace and document links, removes the saved account and key where applicable, and signs out all its devices. Schoology records and OneDrive files remain intact. Revoke provider access separately through the provider.

Signing out alone preserves workspace data. The two sign-in methods have separate workspaces even for the same student. No automatic account linking or transfer is enabled.

## Signing in

### Schoology API key + password (works now)

1. The student gets their own API key at <https://troyschools.schoology.com/api> (Microsoft school login) and copies the **Consumer Key** and **Secret**.
2. They paste it into the site once and pick a **username and password** for the site.
3. The server checks the key with Schoology, then saves it **encrypted in its own box** (table `keyfiles` in `data/app.sqlite`). The box's password is username + login password (AES-256-GCM, key from scrypt), so **the server cannot read a key without the student's password**. The account record only holds the username, Schoology user id, name and a scrypt hash of the password.
4. At sign-in the key file is unlocked and re-sealed for that session with the session's random token, which only the browser keeps (the server stores just its SHA-256). Sessions survive server restarts and end after 60 days without a visit. Legacy sessions without a hard expiration require sign-in again.
5. Forgot password = connect again with a key of the same Schoology user (the username stays tied to that Schoology account). **Delete site data** deletes the account, personal workspace, document links and key file. 5 wrong passwords lock an account for 5 minutes. Old accounts with a plain-text key are moved into an encrypted file at their next sign-in.

### "Sign in with Schoology" (built, waiting for an official app key)

Three-legged OAuth 1.0a: the student taps **Sign in with Schoology**, signs in on Schoology's own page (Schoology hands the login to Microsoft Entra ID), approves, and Schoology sends them back with a verifier. The server trades it for the student's access token, which is kept only in their session (sealed with the browser-held session token). The site never sees the school password.

- The server needs an app key in `.env` (see below). The button only shows when one is set.
- **Status:** with a *personal* API key as the app key, Schoology stops at "Unable to authenticate, there was no valid return URL found" and never calls back (personal keys have no registered domain). Students can't create apps at Troy (`/apps/publisher` is "Private Access Only"), so this needs **an app registered by Troy's Schoology admin** for the domain `zimaos-1.tail78c82d.ts.net`. With that key it should work without code changes.

## Server settings (`.env`)

Next to `docker-compose.yml`, git-ignored, owner-only (`chmod 600`). Only needed for "Sign in with Schoology":

```sh
SCHOOLOGY_APP_KEY=...        # app consumer key
SCHOOLOGY_APP_SECRET=...
PUBLIC_URL=https://zimaos-1.tail78c82d.ts.net   # where Schoology sends students back
```

Microsoft (Word/OneDrive). Needs Troy IT to approve the app for students (requested):

```sh
MS_CLIENT_ID=c88ab2da-1345-4f31-bcb6-1be9bb683bcf   # Azure app "Student Academic Platform" (multi-tenant)
MS_CLIENT_SECRET=...                                # Azure: Certificates & secrets
# In Azure > Authentication add a Web redirect URI: https://zimaos-1.tail78c82d.ts.net/api/ms/callback
MS_CALENDAR=1  # Outlook calendar too. Only after IT approved Calendars.ReadBasic, or Microsoft sign-in stops working
MS_MOCK=1      # instead of all the above: a built-in sample OneDrive and Outlook calendar, for building and testing
```

Each device connects Microsoft on its own; the Microsoft sign-in is sealed with that device's session token like the Schoology key. Permissions asked: `User.Read`, `Files.ReadWrite`, `offline_access`, and with `MS_CALENDAR=1` also `Calendars.ReadBasic` (titles, times and places, not descriptions or attachments). Outlook events are read for the days on screen and never stored; only the main calendar is shown, and nothing is written to Outlook.

Other environment variables: `PORT` (3000), `HOST`, `ALLOWED_ORIGINS` (pages allowed to call the API from a browser, comma-separated, default `https://pqw-6533.github.io`), `SCHOOLOGY_DOMAIN` (default `troyschools.schoology.com`), `DATA_DIR` (Docker volume path).

## Run it

Use a maintained Node 22 release (22.13 or later) or Node 24. The server uses built-in `node:sqlite` and the pinned `ical.js` library. Run `npm ci --ignore-scripts` before starting the server or running tests. See [assignment tools and calendar files](QOL-V2.md).

```sh
npm start                          # http://127.0.0.1:3000
PORT=8080 HOST=0.0.0.0 npm start   # reachable from other devices on the network
```

## Run with Docker (ZimaOS server)

```sh
sudo mkdir -p /DATA/AppData/student-academic-platform
sudo chown 1000:1000 /DATA/AppData/student-academic-platform   # container runs as user "node" (uid 1000)
sudo docker compose up -d --build                               # http://<server>:3000
```

Accounts, key files, workspace database, document links and sessions are kept in `/DATA/AppData/student-academic-platform` (set `DATA_DIR` to change it), so rebuilding or updating the container keeps them. Update by copying in the new code and running `sudo docker compose up -d --build` again; `.env` and the data folder are left alone.

The team server is made public with **Tailscale Funnel** (the Tailscale container on the server: `tailscale funnel --bg 3000`), which gives the HTTPS address `https://zimaos-1.tail78c82d.ts.net`.

## Web page on GitHub Pages

The page lives in `docs/`, served by GitHub Pages from `main` / `/docs`. GitHub Pages only serves static files, and Schoology's API can't be called straight from a browser (no CORS), so:

- The github.io page just forwards to the app on the team server. Running the page from the server itself means the browser only talks to one site, so Chrome shows no "access other devices on your local network" prompt for people on Tailscale (where the server's name points to a private 100.x address).
- Both pages ignore query-string API overrides and clear the old saved API destination. Use the Node server directly for local development.

## Verification and configuration

GitHub Actions runs the Node suite on Node 22 and 24 in UTC, America/Detroit and Asia/Shanghai on every push and pull request. A browser job checks both dashboards at mobile and desktop widths. A Docker job runs `sh scripts/check-workspace-container.sh` against a temporary, network-disabled container.

Run `npm test` from the checkout root with Node 22 or 24. The suite uses Node's built-in test runner, temporary stores, synthetic records and a loopback HTTP smoke test. No district account is needed. The optional `python test/browser.py` requires Python Playwright and its Chromium installation or a `CHROMIUM_PATH` executable. All page requests in that suite are intercepted. Also run `python test/workspace_browser.py` to exercise the real workspace routes and SQLite on loopback using temporary accounts and mocked Schoology data.

- The summary includes `provider`, `sync.complete`, `sync.errors`, and assignments with `sectionId`, `id`, `dueAt` (epoch milliseconds or null), `invalidDue`, `status`, and `submission`. Preserve the provider, user, section and assignment identifiers together. Unknown submission state does not prove non-submission.
- Offset-free times use America/Detroit. Ambiguous or nonexistent local times need review. Course totals prefer the `final` period and fall back to period 0 or unscoped totals. Conflicting totals are excluded. Confirm these conventions with sanitized district examples.
- An upload host outside the API origin requires an explicitly approved HTTPS origin in `SCHOOLOGY_UPLOAD_ORIGINS` (comma separated). External uploads never receive the OAuth header. Leave this empty until the upload contract is confirmed.
- If the revision history is unavailable, malformed or incomplete, HTTP 503 with `status: not_sent` means the server stopped before submitting. A first submission requires an explicit empty history. A submission needs a fresh non-draft receipt and matching student revision to display success. HTTP 202 with `status: unverified` means check Schoology before retrying. A historical revision alone cannot confirm a new write. Verified evidence is cached in memory for up to one hour. This server uses single-process file storage and in-memory limits.

### Diagnosing a partial dashboard

The partial-sync banner describes failed operations in English or Chinese. Only share the banner text or the `sync.errors` array when reporting an issue. Its entries contain a fixed `scope`, a fixed `reason` and a count. The rest of the summary includes private student data.

`sync.complete` controls the general warning and whether the server can cache the whole result. The dashboard uses `sync.completeness` for individual calculations.

| Field | What it covers |
|---|---|
| `grades` | Current course totals. The mean uses available numeric grades, including zero. Missing historical course names do not hide it. |
| `assignments` | All current assignment lists loaded. |
| `deadlines` | Dates on loaded assignments can be placed on the calendar or are explicitly undated. |
| `submissions` | Requested dropbox checks completed. Failures also mark the affected assignments. |

The past-14-days percentage requires the assignment lists, trustworthy deadlines, at least one recent item and reliable completion evidence for those items. A failed submission check outside that window does not block the percentage. A gradebook outage can also hide completion because grades and exceptions affect whether work is done. A failed refresh preserves the last snapshot and its timestamp.

## Safety checks

Every request goes through `lib/guard.js` before anything else happens:

- **Requests:** only GET/HEAD/POST/DELETE/OPTIONS; addresses up to 2 KB; headers up to 16 KB; malformed HTTP gets 400 and the connection is closed; slow clients are cut off (20 s for headers, 3 min per request).
- **Bodies:** JSON only (other content types get 415), size-capped per route, at most 8 levels deep, no `__proto__`/`constructor` keys. Each route accepts **only its own fields**, each with a type, length and format rule (IDs digits only, no control characters, passwords up to 200, links up to 2000...). Unknown fields are refused.
- **Sign-in:** a malformed login gets the same answer as a wrong password; 5 wrong passwords lock the account for 5 minutes; per-client limits on sign-up/login.
- **Uploads:** up to 25 MB; names cleaned and capped; programs and scripts are refused by extension (`.exe .bat .ps1 .js .vbs .msi .sh .apk ...`) and by content (Windows/Linux/Mac programs and `#!` scripts, even when renamed).
- **Rate limits:** 600 API requests a minute per client (the real client behind Tailscale Funnel, from the proxy's `X-Forwarded-For`), plus tighter limits per action.
- **Responses:** `Content-Security-Policy` (no inline scripts on the main page), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: no-referrer`, HSTS over https; hidden files are never served.
- **Crashes:** each request's errors are caught; anything unexpected is logged without request details and the container restarts.

`test/guard.test.js` sends hostile requests of each kind.

## Layout

| Path | What |
|---|---|
| `server.js` | HTTP server, rate limits, scoped cache and static files |
| `lib/schoology.js` | Schoology REST client: OAuth 1.0a (two-legged personal keys and three-legged sign-in), file upload, submissions |
| `lib/summary.js`, `lib/schoology-model.js`, `lib/time.js` | Bounded collection, provider field mapping and school calendar |
| `lib/submission.js`, `docs/client.js` | Revision verification and shared browser transport |
| `lib/db.js`, `lib/records.js` | SQLite store `data/app.sqlite` (owner-only, WAL): accounts, sessions, document links, encrypted key boxes. Old JSON files / `.enc` key files are imported on first use and kept as `*.migrated` backups; an interrupted import is finished at the next start without reading the file again, and deleting or reconnecting an account also removes it from the old files and backups |
| `lib/store.js` | Account list (uid, name, password hash; no keys) |
| `lib/vault.js` | Per-user encrypted key boxes and per-session sealing |
| `lib/materials.js` | Course folders/files and personal Schoology resources |
| `lib/outlook.js`, `docs/outlook.js` | Outlook events in the calendar (read-only) and the sample events |
| `lib/msgraph.js`, `lib/docx.js`, `lib/links.js` | Microsoft sign-in + OneDrive (Graph) calls and the sample drive (`MS_MOCK=1`); blank .docx maker; per-student document links |
| `lib/account.js` | Resolve the trusted provider identity and isolated workspace owner from server records and the active session |
| `lib/auth.js` | Password hashing, sessions (60 days, renewed on each visit), wrong-password lockout |
| `lib/workspace.js` | SQLite schema, owner checks, validation and transactions |
| `docs/academic.js`, `docs/workspace.js`, `docs/calendar.js` | Shared models, personal editors, calendar and their bilingual labels |
| `docs/` | The web page: `main.html`, `app.js`, `i18n.js` (shared English and Chinese text), `style.css`; also the GitHub Pages folder. Design by huangchenghao114514-beep (`student_academic_platform.html` is the original mockup) |
| `docs/classic/` | The previous, plain version of the page (also on branch `backup-old-ui`), at `/classic/main.html` |
| `Dockerfile`, `docker-compose.yml` | Container setup for the server |

## API

| Method | Path | Body | Does |
|---|---|---|---|
| GET | `/api/config` | | `{schoologySignIn, schoologyDomain}` |
| GET | `/api/oauth/start?return=URL` | | "Sign in with Schoology": redirects to Schoology; comes back via `/api/oauth/callback` to `URL#sap_token=...` (URL must be this site or in `ALLOWED_ORIGINS`) |
| POST | `/api/users` | `{username, key, secret, password}` | Check the key with Schoology, save it encrypted, set the password, sign in. Same username + key of the same Schoology user again = reset password |
| POST | `/api/login` | `{username, password}` | Sign in, returns `{token}` |
| POST | `/api/logout` | | End this session |
| GET | `/api/me/account` | | Current server-side username and sign-in method for deletion confirmation |
| GET | `/api/me/workspace` | | Read this account's version and personal items |
| POST | `/api/me/workspace` | `{op, version, kind, id?, fields?}` | Apply one change and return the new snapshot |
| GET | `/api/me/summary` | | Courses (each with its full gradebook: periods, category averages, every graded item), assignments (cached 60 s, `?refresh=1` to skip) |
| POST | `/api/me/upload` | raw file, `X-Filename` header | Upload one file to Schoology's temporary storage, returns `{id}` (max 25 MB) |
| GET | `/api/me/submission?sectionId=…&assignmentId=…` | | Check for an existing submitted revision |
| POST | `/api/me/submit` | `{sectionId, assignmentId, fileIds}` or `{..., text}` | Turn in homework (a new Schoology submission revision) |
| GET | `/api/me/summary/stream` | | Same summary as JSON lines, one per stage (`partial: true`), then the finished one |
| GET | `/api/me/course/materials?section=ID&folder=ID` | | One folder of a course (folder 0 = top): folders, files (name, size, type), links, pages, assignments |
| GET | `/api/me/assignment/files?sectionId=…&assignmentId=…` | | Teacher attachments and the student's turned-in files |
| POST | `/api/me/file` | `{path}` | A file's Schoology download path → a temporary link to it |
| GET | `/api/me/resources` | | Your Schoology Resources and group collections |
| GET | `/api/me/links` | | Documents linked to assignments: `{links: {"section:assignment": [{id, kind, itemId, name, webUrl, via, at}]}}` |
| POST | `/api/me/links` | `{sectionId, assignmentId, url, name?}` or `{..., itemId}` | Link a pasted https link, or a OneDrive file by ID |
| DELETE | `/api/me/links` | `{sectionId, assignmentId, linkId}` | Unlink (the file itself is kept) |
| GET | `/api/me/ms` | | `{enabled, mock, connected, account}` for this device |
| POST | `/api/me/ms/start` | `{returnTo}` | Returns the Microsoft sign-in URL; Microsoft comes back via `/api/ms/callback` to `returnTo#ms_handoff=...` |
| POST | `/api/me/ms/finish` | `{handoff}` | Collect the sign-in (only the session that started it, once, within 5 minutes) |
| POST | `/api/me/ms/disconnect` | | Forget this device's Microsoft sign-in |
| GET | `/api/me/ms/files?folder=ID` or `?q=text` | | OneDrive folder contents or search |
| POST | `/api/me/ms/create` | `{sectionId, assignmentId, title, course}` | Create a Word document for the assignment and link it |
| DELETE | `/api/me` | `{password}` or OAuth `{"confirm":"DELETE"}` | Delete site data and end all sessions for this sign-in |

Calls after sign-in send `Authorization: Bearer <token>`.
