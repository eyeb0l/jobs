#!/usr/bin/env bash
# Build the production bundle into .next-prod and (re)start the user service.
# Safe to run while developing: dev uses .next/dev and .data/dev.
set -euo pipefail
cd "$(dirname "$0")/.."

pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
JOBS_DIST_DIR=.next-prod JOBS_ALLOWED_ORIGINS=squiggle.spaniel-delta.ts.net:4850 pnpm exec next build

install -D -m 644 ops/jobs.service "$HOME/.config/systemd/user/jobs.service"
systemctl --user daemon-reload
systemctl --user enable jobs.service >/dev/null
systemctl --user restart jobs.service

for _ in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:4850/api/health >/dev/null 2>&1; then
    echo "jobs.service is up on 127.0.0.1:4850"
    exit 0
  fi
  sleep 1
done
echo "jobs.service did not become healthy; see: journalctl --user -u jobs.service -n 50" >&2
exit 1
