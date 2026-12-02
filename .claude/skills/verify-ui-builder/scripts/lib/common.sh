# Shared helpers for vub: paths, run state, process groups, ports and readiness waits.
# Sourced by scripts/vub; not meant to be executed directly.

SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
# VUB_REPO_ROOT drives another checkout (e.g. a PR worktree) with this copy of the harness.
REPO_ROOT="${VUB_REPO_ROOT:-$(git -C "$SKILL_DIR" rev-parse --show-toplevel)}"
BUILDER_DIR="$REPO_ROOT/apps/builder"
VUB_HOME="${VUB_HOME:-$HOME/.cache/verify-ui-builder}"
# Playwright is pinned, with integrity hashes, by scripts/playwright/package-lock.json, which
# 'vub setup' installs with npm ci. The version is read from that lockfile so the two never drift.
PW_LOCK_DIR="$SKILL_DIR/scripts/playwright"
PW_VERSION="$(node -p "require(process.argv[1]).packages['node_modules/playwright'].version" \
  "$PW_LOCK_DIR/package-lock.json" 2>/dev/null || true)"
PW_DIR="$VUB_HOME/playwright-$PW_VERSION"
PW_MODULE="$PW_DIR/node_modules/playwright"
RUNS_DIR="$VUB_HOME/runs"
# One "current run" pointer per checkout, so sibling worktrees never drive each other's instances.
REPO_KEY="$(printf '%s' "$REPO_ROOT" | shasum | cut -c1-10)"
CURRENT_FILE="$VUB_HOME/current/$REPO_KEY"

log() { printf '[vub] %s\n' "$*" >&2; }
die() { printf '[vub] ERROR: %s\n' "$*" >&2; exit 1; }

# ---- run state -------------------------------------------------------------------------------

run_id() {
  if [ -n "${VUB_RUN:-}" ]; then printf '%s' "$VUB_RUN"; return; fi
  [ -f "$CURRENT_FILE" ] || die "no active run for $REPO_ROOT; start one with 'vub launch'"
  cat "$CURRENT_FILE"
}
run_dir() { printf '%s/%s' "$RUNS_DIR" "$(run_id)"; }
evidence_dir() { printf '%s/evidence' "$(run_dir)"; }
state_file() { printf '%s/state.env' "$(run_dir)"; }

new_run() {
  local id
  id="$(basename "$REPO_ROOT")-$(date +%Y%m%d-%H%M%S)"
  mkdir -p "$RUNS_DIR/$id"/{evidence,logs,scratch} "$(dirname "$CURRENT_FILE")"
  printf '%s' "$id" >"$CURRENT_FILE"
  # Record what is being verified, so doctor can flag a checkout that moved under a live run.
  {
    printf 'REPO_ROOT=%q\n' "$REPO_ROOT"
    printf 'GIT_HEAD=%q\n' "$(git -C "$REPO_ROOT" rev-parse --short HEAD)"
    printf 'GIT_DIRTY=%q\n' "$(git -C "$REPO_ROOT" status --porcelain | wc -l | tr -d ' ')"
  } >"$RUNS_DIR/$id/state.env"
  chmod 600 "$RUNS_DIR/$id/state.env"   # holds the browser driver's access token
  printf '%s' "$id"
}

# Reuse the active run, or start an empty one (for Docker-only checks that need no dev server).
ensure_run() {
  if [ -z "${VUB_RUN:-}" ] && [ ! -f "$CURRENT_FILE" ]; then
    VUB_RUN="$(new_run)"
    export VUB_RUN
    log "started run $VUB_RUN"
  fi
}

# state.env is read-modify-written by every vub command, sometimes concurrently (two shells, a
# background build). A mkdir lock serializes writers (macOS has no flock) and each rewrite goes
# through its own mktemp file, so no update is lost and readers never see a partial file.
with_state_lock() {
  local lock waited=0 holder rc
  lock="$(state_file).lock"
  until mkdir "$lock" 2>/dev/null; do
    holder="$(cat "$lock/pid" 2>/dev/null || true)"
    if [ -n "$holder" ] && ! kill -0 "$holder" 2>/dev/null; then rm -rf "$lock"; continue; fi
    waited=$((waited + 1))
    [ "$waited" -gt 400 ] && die "state lock $lock held for 20s by pid ${holder:-?}; remove it if no vub command runs"
    sleep 0.05
  done
  printf '%s' "$$" >"$lock/pid"
  if "$@"; then rc=0; else rc=$?; fi
  rm -rf "$lock"
  return "$rc"
}

_state_rewrite() {
  local key="$1" mode="$2" value="${3:-}" file tmp
  file="$(state_file)"
  tmp="$(mktemp "$file.XXXXXX")"
  grep -v "^$key=" "$file" >"$tmp" 2>/dev/null || true
  [ "$mode" = set ] && printf '%s=%q\n' "$key" "$value" >>"$tmp"
  mv "$tmp" "$file"
}

state_set() { with_state_lock _state_rewrite "$1" set "$2"; }
state_unset() { with_state_lock _state_rewrite "$1" unset; }

state_get() {
  local key="$1" line
  line="$(grep "^$key=" "$(state_file)" 2>/dev/null | tail -1)" || true
  [ -n "$line" ] || return 1
  eval "printf '%s' ${line#*=}"
}

# ---- processes -------------------------------------------------------------------------------

# Start a command in its own process group, detached from this shell; prints the group id.
# Cleanup kills exactly this group, never processes matched by name.
start_group() {
  local logfile="$1" workdir="$2"
  shift 2
  set -m
  (cd "$workdir" && exec nohup "$@" >>"$logfile" 2>&1 </dev/null) &
  local pid=$!
  set +m
  printf '%s' "$pid"
}

group_alive() { [ -n "${1:-}" ] && kill -0 -- "-$1" 2>/dev/null; }

proc_started() { ps -o lstart= -p "$1" 2>/dev/null | sed 's/^ *//; s/ *$//'; }

# Record a group under $key together with its leader's start time, the identity cleanup checks.
track_group() {
  state_set "$1" "$2"
  state_set "${1}_STARTED" "$(proc_started "$2")"
}

# True when the group recorded under $key is still the one this run started. A group ID cannot be
# reused while any process is in that group, so: leader alive -> its start time must match;
# leader gone -> any remaining member still belongs to our original group.
group_is_ours() {
  local key="$1" pgid started
  pgid="$(state_get "$key" || true)"
  [ -n "$pgid" ] || return 1
  started="$(state_get "${key}_STARTED" || true)"
  if ps -p "$pgid" >/dev/null 2>&1; then
    [ -n "$started" ] && [ "$(proc_started "$pgid")" = "$started" ]
  else
    pgrep -g "$pgid" >/dev/null 2>&1
  fi
}

# Stop the group recorded under $key if (and only if) it is still ours, then forget it.
stop_tracked() {
  local key="$1" label="$2" pgid
  pgid="$(state_get "$key" || true)"
  if [ -z "$pgid" ]; then
    log "$label: nothing recorded"
  elif group_is_ours "$key"; then
    kill -TERM -- "-$pgid" 2>/dev/null || true
    for _ in $(seq 1 20); do group_alive "$pgid" || break; sleep 0.5; done
    group_alive "$pgid" && kill -KILL -- "-$pgid" 2>/dev/null || true
    log "stopped $label (process group $pgid)"
  elif group_alive "$pgid"; then
    log "$label: process group $pgid is alive but not the one this run started; NOT killing it"
  else
    log "$label already stopped"
  fi
  state_unset "$key"
  state_unset "${key}_STARTED"
}

# True when the TCP listener on $port belongs to process group $pgid (i.e. we own the port).
port_owned_by() {
  local port="$1" pgid="$2" pid
  for pid in $(lsof -nP -iTCP:"$port" -sTCP:LISTEN -t 2>/dev/null); do
    [ "$(ps -o pgid= -p "$pid" | tr -d ' ')" = "$pgid" ] && return 0
  done
  return 1
}

free_port() { node -e "const s=require('net').createServer();s.listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close()})"; }

port_in_use() { lsof -nP -iTCP:"$1" -sTCP:LISTEN -t >/dev/null 2>&1; }

# Poll until $url answers HTTP 200 or $timeout seconds pass. Optional $pgid aborts early if it dies.
wait_http() {
  local url="$1" timeout="$2" pgid="${3:-}" waited=0
  until [ "$(curl -s -o /dev/null -w '%{http_code}' "$url" 2>/dev/null)" = "200" ]; do
    [ -n "$pgid" ] && ! group_alive "$pgid" && return 1
    [ "$waited" -ge "$timeout" ] && return 1
    sleep 2; waited=$((waited + 2))
  done
}

require_playwright() {
  [ -d "$PW_MODULE" ] || die "Playwright $PW_VERSION is not installed; run 'vub setup' first"
}

browser_cmd() {
  VUB_DRIVER_URL="$(state_get DRIVER_URL || die 'no browser in this run; run vub launch')" \
    VUB_DRIVER_TOKEN="$(state_get DRIVER_TOKEN || die 'no driver token in this run; relaunch')" \
    node "$SKILL_DIR/scripts/browser.mjs" "$@"
}
