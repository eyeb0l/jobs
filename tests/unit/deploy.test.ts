import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("a failed build or unhealthy release leaves the previous Jobs service restartable", t => {
  const home = mkdtempSync(join(tmpdir(), "jobs-deploy-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  cpSync("ops", join(home, "ops"), { recursive: true });
  const bin = join(home, "bin");
  mkdirSync(bin);
  const stub = (cmd: string, body: string) => writeFileSync(join(bin, cmd), "#!/bin/bash\nset -eu\n" + body, { mode: 0o700 });
  stub("git", 'test "$*" = "archive HEAD"; tar -cf - ops');
  stub("pnpm", `
    if [[ "$*" == 'exec node --conditions=react-server --import tsx ops/check-pdf.ts' ]]; then
      [[ $MODE != missing-chromium ]] || exit 1
    fi
    if [[ "$1" == install ]]; then mkdir node_modules; echo "$MODE" >node_modules/version; fi
    if [[ "$*" == 'exec next build' ]]; then
      mkdir -p .next-prod/static
      echo "$MODE" >.next-prod/static/site.css
      [[ $MODE != interrupted ]] || exit 143
      echo "$MODE" >.next-prod/BUILD_ID
    fi
  `);
  stub("sleep", "exit 0");
  stub("systemctl", `
    echo "$*" >> "$HOME/calls"
    case "$2" in
      is-enabled) if [[ -f $HOME/enabled ]]; then echo enabled; else echo disabled; exit 1; fi ;;
      enable) touch "$HOME/enabled" ;;
      disable) rm -f "$HOME/enabled" ;;
      restart) cp "$HOME/.config/systemd/user/jobs.service" "$HOME/restarted" ;;
    esac
    if [[ $2 == is-active && ! -f $HOME/restarted ]]; then
      [[ $MODE != unavailable ]] || exit 1
      [[ $MODE != stopped-* ]] || exit 3
      exit 0
    fi
    if [[ $MODE == "stop-$2" && ! -f $HOME/interrupted ]]; then
      touch "$HOME/interrupted"
      kill -TERM "$PPID"
    fi
    if [[ $2 == is-active && $MODE == inactive ]]; then exit 1; fi
  `);
  stub("curl", `
    while [[ "$1" != -o ]]; do shift; done
    case "$5" in
      */api/health)
        id=$(sed -n 's/^Environment=JOBS_RELEASE=//p' "$HOME/.config/systemd/user/jobs.service")
        [[ $MODE != stale ]] || id="old"
        printf '{"ok":true,"release":"%s"}' "$id" >"$2"
        ;;
      */_next/static/site.css)
        echo "$MODE" >"$2"
        [[ $MODE != *broken ]] || echo 'wrong stylesheet' >"$2"
        ;;
      *) exit 1;;
    esac
    if [[ $MODE == redirect ]]; then echo 302; else echo 200; fi
  `);

  const unit = join(home, ".config/systemd/user/jobs.service");
  const read = (file: string) => readFileSync(file, "utf8").trim();
  function deploy(mode: string, status: number, closeLog = false) {
    rmSync(join(home, "restarted"), { force: true });
    const args = closeLog ? ["-o", "pipefail", "-c", "bash ops/deploy.sh 2>&1 | head -c 0"] : ["ops/deploy.sh"];
    const result = spawnSync("bash", args, {
      cwd: home, encoding: "utf8", timeout: 15_000,
      env: { NODE_ENV: "test", HOME: home, PATH: bin + ":/usr/bin:/bin", MODE: mode },
    });
    assert.equal(result.status, status, mode + " " + result.stderr);
    return existsSync(unit) ? read(unit) : "";
  }
  assert.equal(deploy("stop-restart", 143), "");
  assert.match(read(join(home, "calls")), /disable --now jobs\.service\n--user daemon-reload$/);
  const legacy = "[Service]\nWorkingDirectory=%h/jobs\nExecStart=/usr/bin/local-start";
  writeFileSync(unit, legacy);
  assert.equal(deploy("unavailable", 1), legacy);
  assert.equal(existsSync(join(home, "restarted")), false);
  for (const mode of ["stop-enable", "stop-restart", "stop-is-active"]) {
    rmSync(join(home, "interrupted"));
    assert.equal(deploy(mode, 143), legacy);
    assert.equal(read(join(home, "restarted")), legacy);
    assert.equal(existsSync(join(home, "enabled")), false, mode);
  }
  rmSync(join(home, "interrupted"));
  assert.equal(deploy("stop-restart", 143, true), legacy);
  assert.equal(read(join(home, "restarted")), legacy);
  assert.equal(deploy("stopped-broken", 1), legacy);
  assert.match(read(join(home, "calls")), /stop jobs\.service$/);
  assert.equal(existsSync(join(home, "enabled")), false);
  const previous = deploy("working", 0);
  rmSync(join(home, "interrupted"));
  assert.equal(deploy("stop-restart", 143), previous);
  assert.equal(existsSync(join(home, "enabled")), true);
  const dir = previous.match(/^WorkingDirectory=%h\/(.+)$/m)![1]!;
  const calls = read(join(home, "calls"));
  assert.equal(deploy("interrupted", 143), previous);
  assert.equal(deploy("missing-chromium", 1), previous);
  assert.equal(read(join(home, "calls")), calls);
  for (const mode of ["redirect", "stale", "broken", "inactive"]) {
    assert.equal(deploy(mode, 1), previous);
    assert.match(read(join(home, "calls")), /restart jobs\.service$/);
  }
  assert.notEqual(deploy("replacement", 0), previous);
  for (const file of ["node_modules/version", ".next-prod/BUILD_ID", ".next-prod/static/site.css"]) {
    assert.equal(read(join(home, dir, file)), "working");
  }
});
