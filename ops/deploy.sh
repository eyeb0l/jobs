#!/usr/bin/env bash
# Build a complete release before switching the service, including its runtime dependencies.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
state="$HOME/.local/state/jobs"
units="$HOME/.config/systemd/user"
unit="$units/jobs.service"
mkdir -p "$state/releases" "$units"
exec 9>"$state/deploy.lock"
flock -n 9 || { echo "Another Jobs release is running." >&2; exit 1; }

release=$(mktemp -d "$state/releases/build-XXXXXXXX")
id=${release##*/}
scratch=$(mktemp -d "$units/.jobs-XXXXXXXX")
activated=false
healthy_release=false
enablement=disabled
restore_action=restart

rollback() {
  echo "Release $id failed. Check journalctl --user -u jobs.service -n 50." >&2
  if [[ -f $scratch/old ]]; then
    echo "Restoring the previous service." >&2
    mv -T "$scratch/old" "$unit" || return 1
    systemctl --user daemon-reload || return 1
    if [[ $enablement == disabled ]]; then systemctl --user disable jobs.service || return 1; fi
    systemctl --user "$restore_action" jobs.service
  else
    systemctl --user disable --now jobs.service &&
      rm -- "$unit" &&
      systemctl --user daemon-reload
  fi
}

cleanup() {
  # A logging pipeline can close when the release is interrupted.
  trap '' HUP INT TERM PIPE
  if ! "$activated" || [[ -f $scratch/new ]]; then
    rm -rf -- "$release"
  elif ! "$healthy_release" && ! rollback; then
    echo "Rollback failed. Check $unit and $scratch before restarting." >&2
    exit 1
  fi
  rm -rf -- "$scratch"
}
trap cleanup EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

git archive HEAD | tar -x -C "$release"
cd "$release"
(
  export JOBS_DATA_DIR="$scratch/data" JOBS_KEY_FILE="" JOBS_SCHEDULER=off
  pnpm install --frozen-lockfile
  pnpm typecheck
  pnpm test
  # The service uses the account's default browser cache.
  unset PLAYWRIGHT_BROWSERS_PATH
  pnpm exec node --conditions=react-server --import tsx ops/check-pdf.ts
  JOBS_DIST_DIR=.next-prod JOBS_ALLOWED_ORIGINS=squiggle.spaniel-delta.ts.net:4850 pnpm exec next build
)
test -s .next-prod/BUILD_ID
css=$(find .next-prod/static -type f -name '*.css' -print -quit)
test -s "$css"

fetch() {
  local status
  status=$(curl -fs --max-time 2 -o "$scratch/body" -w '%{http_code}' "http://127.0.0.1:4850/$1") && [[ $status == 200 ]]
}
healthy() {
  for ((i=0; i<30; i++)); do
    if systemctl --user is-active --quiet jobs.service &&
       fetch api/health && [[ $(<"$scratch/body") == "{\"ok\":true,\"release\":\"$id\"}" ]] &&
       fetch "_next/${css#.next-prod/}" && cmp -s "$css" "$scratch/body"; then
      return 0
    fi
    sleep 1
  done
  return 1
}

sed "s/@RELEASE@/$id/g" ops/jobs.service > "$scratch/new"
if [[ -f $unit ]]; then
  enablement=$(systemctl --user is-enabled jobs.service) || [[ $enablement == disabled ]]
  systemctl --user is-active --quiet jobs.service || {
    [[ $? == 3 ]] || exit 1
    restore_action=stop
  }
  cp "$unit" "$scratch/old"
fi
# Once the atomic rename consumes new, retain the release even if rollback fails.
activated=true
mv -T "$scratch/new" "$unit"
systemctl --user daemon-reload
if [[ $enablement == disabled ]]; then systemctl --user enable jobs.service >/dev/null; fi
systemctl --user restart jobs.service
healthy
healthy_release=true
echo "jobs.service is serving $id on 127.0.0.1:4850"
