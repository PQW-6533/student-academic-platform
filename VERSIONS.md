# Identifying and rolling back builds

The dashboard and static competition demo have independent release histories. Use **MAJOR.MINOR.PATCH**. Bump MAJOR for incompatible interfaces or storage changes, MINOR for compatible functionality and PATCH for compatible fixes. While MAJOR is zero, explicitly review compatibility before every upgrade. Match the app version in `package.json` and `package-lock.json` and tag approved stable GitHub releases `vMAJOR.MINOR.PATCH`. Never reuse a tag.

## Identify a running image

The live footer and **Account → Settings · Application version** use the build embedded in the running server's configuration response. `GET /api/version` returns only the app version, full commit, branch and UTC build timestamp. Follow the short commit link to inspect the exact revision. Direct Node starts lack a Docker stamp and display the package version with unavailable metadata. A detached checkout may have no branch.

Docker BuildKit reads HEAD and loose or packed references through a temporary read-only context mount. Git configuration, credentials and history are excluded. The image keeps only the validated build stamp. A cached build layer retains its original time. Use a clean checkout since HEAD cannot identify uncommitted edits. For CI archives without Git metadata, supply trusted `--build-arg BUILD_COMMIT=<full SHA> --build-arg BUILD_BRANCH=<public branch>`. Never put sensitive information in public branch names or build arguments. Linked worktrees and remote contexts may omit Git metadata.

**Check for updates** asks the server for `GET /api/version/latest`. The server checks the fixed public GitHub latest-release endpoint without credentials, follows no redirects, times out in five seconds and bounds the response. Requests share one cache per process for six hours on success or 15 minutes on failure. Missing releases, private repositories, rate limits, unsupported tags and network failures yield an unavailable result. A release comparison uses numeric stable versions. It cannot identify arbitrary differences between branches with the same version. Checking does not install software.

## Deploy an approved revision

1. Record the current `/api/version`, running image ID and volume location. Retain the old image under a rollback tag. Follow the repository recovery procedure to take a coordinated backup of the data directory, including both databases and protected configuration. Never commit the backup.
2. In a dedicated clean checkout fetch tags and use `git switch --detach <approved-full-SHA>`. Confirm `git rev-parse HEAD` and an empty `git status --porcelain`. Review the release notes and storage compatibility. Run the tests before switching traffic.
3. With the existing private host configuration and unchanged DATA_DIR, use `docker compose build` then `docker compose up -d --no-build`. Verify the returned commit against the approved SHA, confirm the package version, and smoke-test sign-in navigation and read-only views. A repository merge alone does not update the server.
4. To roll back, select the recorded prior SHA in that checkout and repeat the build and startup steps, or reuse the retained image by pinning it in a Compose override with `image` and `--no-build`. If storage is incompatible, stop writes, preserve the current data and follow the coordinated recovery procedure before restarting. Reconcile account deletions and intervening writes before restoring backups. Verify the running commit again. Never delete the data volume to roll back code.

## Competition demo

GitHub Pages serves static files from `docs`. Its bilingual footer identifies the demo version, source commit and packaging time. It performs no API request, storage access or update check. The linked revision contains the demo assets before the footer was stamped. This is separate from the later publication commit and the server image.

When changing demo assets (including shared calculator or style files), commit them first. From a clean docs tree run `node scripts/stamp-demo.mjs 1.2.2` with the chosen new demo version, then commit `docs/demo.html`. Update the asset list in the script when introducing new dependencies. CI compares a digest of the bundled sources, excluding only the stamp. Verify the published footer after an approved Pages build. Roll back by restoring the complete matching demo asset set and stamp together, checking shared files for live-dashboard compatibility.
