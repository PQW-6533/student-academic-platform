# student-academic-platform
Academic managment platform for Troy School District students

One page that shows a student's work from every school site, so nobody has to jump between them. Schoology is connected first; more sites (College Board, etc.) come later.

## How it works (prototype)

- Each student connects once with a **Schoology personal API key**: sign in at <https://troyschools.schoology.com/api> (Microsoft school login) and copy the Consumer Key and Secret.
- They also pick a **username and password** for this site. The server checks the key with Schoology, then saves it **encrypted in its own file**, `data/keys/<username>.enc`, whose password is username + login password (AES-256-GCM, scrypt). `data/users.json` only holds the username, Schoology user id, name and a scrypt hash of the password. Everything in `data/` is git-ignored and owner-only.
- After that, signing in with username + password opens the dashboard: upcoming and recent assignments, grades and courses, pulled straight from the Schoology API. No more Schoology website visits.

- The **?** button on the page has the linking guide and safety notes.

> The server can't read a key without the user's password. At sign-in the key file is unlocked and re-sealed for that session with the session's random token, which only the browser keeps (the server stores just its SHA-256), so sessions survive restarts and still need the browser's token. Forgot password = connect again with the same Schoology key (the username stays tied to that Schoology user). 5 wrong passwords lock an account for 5 minutes. Old accounts with a plain-text key are moved into an encrypted file at their next sign-in.

## Run it

Needs Node 18 or newer, no packages to install.

```sh
npm start            # http://127.0.0.1:3000
PORT=8080 HOST=0.0.0.0 npm start   # reachable from other devices on the network
```

## Run with Docker (ZimaOS server)

```sh
sudo mkdir -p /DATA/AppData/student-academic-platform
sudo chown 1000:1000 /DATA/AppData/student-academic-platform   # container runs as user "node" (uid 1000)
sudo docker compose up -d --build                               # http://<server>:3000
```

Accounts and keys are kept in `/DATA/AppData/student-academic-platform` (set `DATA_DIR` to change it), so rebuilding or updating the container keeps them. Update with `git pull && sudo docker compose up -d --build`.

## Web page on GitHub Pages

The page lives in `docs/` so GitHub Pages can serve it at <https://pqw-6533.github.io/student-academic-platform/main.html>.
**Repo owner, to turn it on:** Settings → Pages → Source "Deploy from a branch" → `main` / `/docs` → Save. (Pages on a private repo needs a paid plan; on a free plan the repo must be public.)

GitHub Pages only serves static files, and Schoology's API can't be called straight from a browser (no CORS), so the page still needs this server running somewhere:

- The github.io page just forwards to the app on the team server, `https://zimaos-1.tail78c82d.ts.net/main.html` (ZimaOS, public via Tailscale Funnel). Running the page from the server itself means the browser only talks to one site, so Chrome shows no "access other devices on your local network" prompt for people on Tailscale (where that name points to a private 100.x address).
- To use a server elsewhere, open `main.html?api=https://your-server` once (it is remembered; `?api=` resets it). Add that page's origin to the server's `ALLOWED_ORIGINS` env var (comma-separated) if it isn't `https://pqw-6533.github.io`.

## Layout

| Path | What |
|---|---|
| `server.js` | HTTP server: JSON API + static files |
| `lib/schoology.js` | Schoology REST client (OAuth 1.0a, two-legged, personal keys) |
| `lib/store.js` | Saves username → key/secret in `data/users.json` |
| `lib/vault.js` | Per-user encrypted key files (`data/keys/<username>.enc`) and per-session sealing |
| `lib/auth.js` | Password hashing, login sessions (`data/sessions.json`), wrong-password lockout |
| `docs/` | The web page (`main.html`, plain HTML/CSS/JS); also the GitHub Pages folder |

## API

| Method | Path | Body | Does |
|---|---|---|---|
| POST | `/api/users` | `{username, key, secret, password}` | Check the key with Schoology, save it, set the password, sign in. Same username + key of the same Schoology user again = reset password |
| POST | `/api/login` | `{username, password}` | Sign in, returns `{token}` |
| POST | `/api/logout` | | End this session |
| GET | `/api/me/summary` | | Courses (each with its full gradebook: periods, category averages, every graded item), assignments, grades (cached 60 s, `?refresh=1` to skip) |
| POST | `/api/me/upload` | raw file, `X-Filename` header | Upload one file to Schoology's temporary storage, returns `{id}` (max 25 MB) |
| POST | `/api/me/submit` | `{sectionId, assignmentId, fileIds}` or `{..., text}` | Turn in homework (a new Schoology submission revision) |
| DELETE | `/api/me` | `{password}` | Delete the account and its saved key |

Calls after sign-in send `Authorization: Bearer <token>`.
