# Hosting on squiggle

The app runs as the `iris` user service `jobs.service`. Open **https://squiggle.spaniel-delta.ts.net:4850** from a device on the tailnet, signed in as `eyeb0l@github`.

| | |
|---|---|
| Listener | `127.0.0.1:4850` (loopback only) |
| Public route | Tailscale Serve HTTPS :4850 → 127.0.0.1:4850 (tailnet only, no Funnel) |
| Unit | `~/.config/systemd/user/jobs.service` (repo copy: `ops/jobs.service`) |
| Build | `.next-prod/` (separate from dev's `.next/dev`) |
| Data | `~/.local/share/jobs/jobs.db` (0600, dir 0700) |
| Encryption key | `~/.config/jobs/master.key` (0600). **Back it up separately.** Without it the data cannot be decrypted. |

## Environment (set in the unit)

| Variable | Purpose |
|---|---|
| `JOBS_DATA_DIR` | SQLite directory |
| `JOBS_KEY_FILE` | AES key path (created on first use; never overwritten) |
| `JOBS_DIST_DIR=.next-prod` | production build directory |
| `JOBS_SECURE_COOKIES=1` | Secure session cookies (HTTPS via Tailscale) |
| `JOBS_ALLOWED_ORIGINS` | Server Action origin allow-list (the ts.net host:port) |
| `JOBS_TAILSCALE_USERS` | comma-separated tailnet logins allowed through `proxy.ts`; empty disables the check |
| `JOBS_SCHEDULER=off` | disable background fetching (tests) |
| `JOBS_AI_PROVIDER=mock` | simulated AI (tests only) |

API keys are entered in the app (Settings) and stored encrypted. `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `ADZUNA_APP_KEY` / `REED_API_KEY` environment variables also work as a fallback.

## Deploy or update

```sh
cd ~/.t3/projects/jobs
pnpm release        # install, typecheck, unit tests, build to .next-prod, install unit, restart, health check
```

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
