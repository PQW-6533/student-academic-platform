# student-academic-platform
Academic managment platform for Troy School District students

One page that shows a student's work from every school site, so nobody has to jump between them. Schoology is connected first; more sites (College Board, etc.) come later.

## How it works (prototype)

- Each student connects once with a **Schoology personal API key**: sign in at <https://troyschools.schoology.com/api> (Microsoft school login) and copy the Consumer Key and Secret.
- The server checks the key with Schoology and saves it under a username in `data/users.json` (git-ignored, owner-only file).
- After that, typing the username opens the dashboard: upcoming and recent assignments, grades and courses, pulled straight from the Schoology API. No more Schoology website visits.

> Prototype only: anyone who knows a username can see that student's dashboard, and keys are stored unencrypted on the server. Real logins (e.g. "Sign in with Microsoft") and encrypted keys are the next step before anyone else uses it.

## Run it

Needs Node 18 or newer, no packages to install.

```sh
npm start            # http://127.0.0.1:3000
PORT=8080 HOST=0.0.0.0 npm start   # reachable from other devices on the network
```

## Web page on GitHub Pages

The page lives in `docs/` so GitHub Pages can serve it at <https://pqw-6533.github.io/student-academic-platform/main.html>.
**Repo owner, to turn it on:** Settings → Pages → Source "Deploy from a branch" → `main` / `/docs` → Save. (Pages on a private repo needs a paid plan; on a free plan the repo must be public.)

GitHub Pages only serves static files, and Schoology's API can't be called straight from a browser (no CORS), so the page still needs this server running somewhere:

- By default the github.io page talks to `http://127.0.0.1:3000`, a server running on the same device.
- To use a server elsewhere, open `main.html?api=https://your-server` once (it is remembered; `?api=` resets it). Add that page's origin to the server's `ALLOWED_ORIGINS` env var (comma-separated) if it isn't `https://pqw-6533.github.io`.

## Layout

| Path | What |
|---|---|
| `server.js` | HTTP server: JSON API + static files |
| `lib/schoology.js` | Schoology REST client (OAuth 1.0a, two-legged, personal keys) |
| `lib/store.js` | Saves username → key/secret in `data/users.json` |
| `docs/` | The web page (`main.html`, plain HTML/CSS/JS); also the GitHub Pages folder |

## API

| Method | Path | Body | Does |
|---|---|---|---|
| POST | `/api/users` | `{username, key, secret}` | Check the key with Schoology and save it |
| GET | `/api/users/:username/summary` | | Courses, assignments, grades (cached 60 s, `?refresh=1` to skip) |
| DELETE | `/api/users/:username` | `{secret}` | Forget the saved key |
