# Hosting on squiggle

The app runs as the `iris` user service `jobs.service`. Open **https://squiggle.spaniel-delta.ts.net:4850** from a device on the tailnet, signed in as `eyeb0l@github`.

| | |
|---|---|
| Listener | `127.0.0.1:4850` (loopback only) |
| Public route | Tailscale Serve HTTPS :4850 → 127.0.0.1:4850 (tailnet only, no Funnel) |
| Unit | `~/.config/systemd/user/jobs.service` (template in `ops/jobs.service`) |
| Build | `~/.local/state/jobs/releases/build-*/.next-prod/` with its own runtime dependencies |
| Data | `~/.local/share/jobs/jobs.db` (0600, dir 0700) |
| Encryption key | `~/.config/jobs/master.key` (0600). **Back it up separately.** Without it the data cannot be decrypted. |

## Environment (set in the unit)

| Variable | Purpose |
|---|---|
| `JOBS_DATA_DIR` | SQLite directory |
| `JOBS_KEY_FILE` | AES key path (created on first use; never overwritten) |
| `JOBS_RELEASE` | ID of the installed release, returned by `/api/health` |
| `JOBS_DIST_DIR=.next-prod` | production build directory |
| `JOBS_SECURE_COOKIES=1` | Secure session cookies (HTTPS via Tailscale) |
| `JOBS_ALLOWED_ORIGINS` | Server Action origin allow-list (the ts.net host:port) |
| `JOBS_TAILSCALE_USERS` | comma-separated tailnet logins allowed through `proxy.ts`; empty disables the check |
| `JOBS_SCHEDULER=off` | disable background fetching (tests) |
| `JOBS_AI_PROVIDER=mock` | simulated AI (tests only) |

API keys are entered in the app (Settings) and stored encrypted. `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `ADZUNA_APP_KEY` / `REED_API_KEY` environment variables also work as a fallback.

## Deploy or update

### Updating auto-apply with extension 1.5.4

If auto-apply is in use, stop new work before updating either component. Let any authorised click finish and reconcile uncertain submissions against the board or receipt before retrying. **Stop checks** in extension options also removes site access. Stopping cannot recall an upload or a click already authorised.

After the app update, download the extension from **Settings → Browser extension**, replace the unpacked files and reload it in Chrome. Check the version on the extension card. For a previously enabled browser, select **Check forms only** in Jobs before restarting site checks. Verify **Recent activity** and compare any review warnings with the original advert. Leave automatic sending off until separately authorised.

During the check, compare the visible description with the saved text on each board. A heading or table can make two copies differ, but so can a missing application instruction. If the saved text is complete and the warning persists, check the original and apply manually. Do not change the wording just to clear the warning.

The app and extension must both support advert check version 3. An older worker can still stop or confirm an attempt. An unfinished attempt needs a fresh check under the new rules. If an older extension saves an entire NIJobs or NIJobFinder advert, Jobs flags the new record for a completeness check. Updating the extension alone does not verify that saved text. Compare it with the full page and form, make any corrections under **Edit details**, confirm completeness and re-assess. If both are rolled back, the earlier rules apply again, including to previously saved adverts. Keep checks stopped during rollback. No database migration enforces the new restrictions on an old app.

### Release the app

PDF exports require the matching Playwright Chromium headless shell and its system libraries. After a restore or Playwright upgrade, install the locked dependencies with `pnpm install --frozen-lockfile`, then run `PLAYWRIGHT_SKIP_BROWSER_GC=1 pnpm exec playwright install --only-shell chromium` as the service account with its default browser cache. Use that variable for other Playwright installs sharing this cache too. Garbage collection can remove the browser needed by an active or rollback release. The release runs a synthetic CV through the PDF exporter before it changes the unit. An unavailable browser stops the release while the old service is still in place.

```sh
cd ~/.t3/projects/jobs
pnpm release
```

The release script takes a lock and exports **committed HEAD** to a new directory. Local edits and ignored files such as `.env.local` stay behind. It installs locked dependencies, typechecks, runs unit tests and builds there with isolated data. The running service keeps its original directory throughout the build.

Save unfinished work before a release. Reload open Jobs tabs afterwards. Each fresh build issues new Server Action IDs, so an older form submission may fail.

After a successful build the script replaces the unit, restarts Jobs and checks the active service, the exact release ID and a byte-for-byte copy of a built stylesheet over HTTP. If activation fails or the script receives HUP, INT or TERM during activation, it restores the previous unit, its enablement and whether it was running, or disables the failed first installation. A forced kill or power loss can prevent that recovery. Check the installed unit and the backup in `~/.config/systemd/user/.jobs-*/old` before restarting manually. Rollback does not undo database changes.

Releases that reached activation are retained. Before removing old directories, check `systemctl --user show jobs.service -p WorkingDirectory` and keep the current and previous working releases. Avoid pruning during a release.

## Operate

```sh
systemctl --user status jobs.service --no-pager
journalctl --user -u jobs.service -n 50 --no-pager
systemctl --user restart jobs.service
tailscale serve status
```

The Tailscale route was added with `sudo -n tailscale serve --bg --https=4850 http://127.0.0.1:4850`. Remove only this app's route with `sudo -n tailscale serve --https=4850 off`.

## Backup

Stop the service (or use SQLite's online backup), then copy `~/.local/share/jobs/` and, separately, `~/.config/jobs/master.key`. Settings → Security also offers a decrypted JSON export.

## Forgotten passphrase

Data is encrypted with the key file, not the passphrase, so you can reset it with:
`node -e 'new (require("node:sqlite").DatabaseSync)(process.env.HOME+"/.local/share/jobs/jobs.db").exec("DELETE FROM auth; DELETE FROM sessions")'`
Then visit the app to set a new one.
