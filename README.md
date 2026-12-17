# student-academic-platform
Academic managment platform for Troy School District students

One page that shows a student's work from every school site, so nobody has to jump between them. Schoology is connected first; more sites (College Board, etc.) come later.

## How it works (prototype)

- Each student connects once with a **Schoology personal API key**: sign in at <https://troyschools.schoology.com/api> (Microsoft school login) and copy the Consumer Key and Secret.
- They also pick a **username and password** for this site. The server checks the key with Schoology and saves it, with a scrypt hash of the password, in `data/users.json` (git-ignored, owner-only file).
- After that, signing in with username + password opens the dashboard: upcoming and recent assignments, grades and courses, pulled straight from the Schoology API. No more Schoology website visits.

- The **?** button on the page has the linking guide and safety notes.

> Prototype: Schoology keys are still stored unencrypted on the server. Passwords are hashed (scrypt); sign-in sessions are random tokens (only their SHA-256 is stored, 30 days); 5 wrong passwords lock an account for 5 minutes.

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

- By default the github.io page talks to the team server, `https://zimaos-1.tail78c82d.ts.net` (ZimaOS, made public with Tailscale Funnel).
- To use a server elsewhere, open `main.html?api=https://your-server` once (it is remembered; `?api=` resets it). Add that page's origin to the server's `ALLOWED_ORIGINS` env var (comma-separated) if it isn't `https://pqw-6533.github.io`.

## Layout

| Path | What |
|---|---|
| `server.js` | HTTP server: JSON API + static files |
| `lib/schoology.js` | Schoology REST client (OAuth 1.0a, two-legged, personal keys) |
| `lib/store.js` | Saves username → key/secret in `data/users.json` |
| `lib/auth.js` | Password hashing, login sessions (`data/sessions.json`), wrong-password lockout |
| `docs/` | The web page (`main.html`, plain HTML/CSS/JS); also the GitHub Pages folder |

## API

| Method | Path | Body | Does |
|---|---|---|---|
| POST | `/api/users` | `{username, key, secret, password}` | Check the key with Schoology, save it, set the password, sign in. Same username + same key again = reset password |
| POST | `/api/login` | `{username, password}` | Sign in, returns `{token}` |
| POST | `/api/logout` | | End this session |
| GET | `/api/me/summary` | | Courses, assignments, grades (cached 60 s, `?refresh=1` to skip) |
| DELETE | `/api/me` | `{password}` | Delete the account and its saved key |

Calls after sign-in send `Authorization: Bearer <token>`.
