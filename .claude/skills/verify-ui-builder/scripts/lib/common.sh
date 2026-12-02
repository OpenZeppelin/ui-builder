# Shared helpers for vub: paths, run state, process groups, ports and readiness waits.
# Sourced by scripts/vub; not meant to be executed directly.

SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
# VUB_REPO_ROOT drives another checkout (e.g. a PR worktree) with this copy of the harness.
REPO_ROOT="${VUB_REPO_ROOT:-$(git -C "$SKILL_DIR" rev-parse --show-toplevel)}"
BUILDER_DIR="$REPO_ROOT/apps/builder"
VUB_HOME="${VUB_HOME:-$HOME/.cache/verify-ui-builder}"
PW_VERSION="1.65.1"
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

state_set() {
  local key="$1" value="$2" file
  file="$(state_file)"
  grep -v "^$key=" "$file" >"$file.tmp" 2>/dev/null || true
  printf '%s=%q\n' "$key" "$value" >>"$file.tmp"
  mv "$file.tmp" "$file"
}

state_get() {
  local key="$1" line
  line="$(grep "^$key=" "$(state_file)" 2>/dev/null | tail -1)" || true
  [ -n "$line" ] || return 1
  eval "printf '%s' ${line#*=}"
}

state_unset() {
  local file
  file="$(state_file)"
  grep -v "^$1=" "$file" >"$file.tmp" 2>/dev/null || true
  mv "$file.tmp" "$file"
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

stop_group() {
  local pgid="$1" label="$2"
  group_alive "$pgid" || { log "$label already stopped"; return 0; }
  kill -TERM -- "-$pgid" 2>/dev/null || true
  for _ in $(seq 1 20); do group_alive "$pgid" || break; sleep 0.5; done
  group_alive "$pgid" && kill -KILL -- "-$pgid" 2>/dev/null || true
  log "stopped $label (process group $pgid)"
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
    node "$SKILL_DIR/scripts/browser.mjs" "$@"
}
