# vub setup / launch / doctor for the builder dev server and its driving browser.

# The EVM ecosystem button renders only once the SPA and its adapter list have loaded.
READY_ROLE=button
READY_NAME="Ethereum (EVM)"

cmd_setup() {
  command -v node >/dev/null || die "node is not installed (repo needs >=22.13)"
  command -v pnpm >/dev/null || die "pnpm is not installed (repo pins pnpm 11.11 via packageManager)"
  [ -n "$PW_VERSION" ] || die "cannot read the Playwright version from $PW_LOCK_DIR/package-lock.json"
  # npm ci installs exactly the committed lockfile (versions and integrity hashes); rerun it whenever
  # that lockfile changed since the last setup. Playwright needs no install scripts.
  if [ ! -d "$PW_MODULE" ] || ! cmp -s "$PW_LOCK_DIR/package-lock.json" "$PW_DIR/package-lock.json"; then
    log "installing playwright@$PW_VERSION into $PW_DIR with npm ci (outside the repo; no repo dependency changes)"
    mkdir -p "$PW_DIR"
    cp "$PW_LOCK_DIR/package.json" "$PW_LOCK_DIR/package-lock.json" "$PW_DIR/"
    (cd "$PW_DIR" && npm ci --no-audit --no-fund --ignore-scripts >/dev/null)
  fi
  "$PW_DIR/node_modules/.bin/playwright" install chromium >/dev/null
  log "playwright $PW_VERSION + chromium ready"
  [ -d "$BUILDER_DIR/node_modules/.bin" ] \
    || die "repo deps missing: run 'pnpm install' in $REPO_ROOT (a heavy step), then retry"
  log "repo deps present"
}

# Start the long-lived Playwright driver (scripts/browser-server.mjs) in its own process group.
start_browser() {
  local port pgid token channel="${VUB_BROWSER_CHANNEL:-}"
  if [ -z "$channel" ]; then
    channel=chromium
    [ -d "/Applications/Google Chrome.app" ] && channel=chrome
  fi
  state_set BROWSER_CHANNEL "$channel"
  port="$(free_port)"
  # Any web page the browser visits can POST to 127.0.0.1; the per-run token keeps them out.
  token="$(openssl rand -hex 24)"
  state_set DRIVER_TOKEN "$token"
  pgid="$(VUB_DRIVER_TOKEN="$token" VUB_BROWSER_CHANNEL="$channel" VUB_PLAYWRIGHT_MODULE="$PW_MODULE" VUB_DRIVER_PORT="$port" \
    VUB_PROFILE_DIR="$(run_dir)/scratch/chromium-profile" VUB_EVIDENCE_DIR="$(evidence_dir)" \
    VUB_CONSOLE_LOG="$(run_dir)/logs/browser-console.log" VUB_APP_URL="$(state_get APP_URL || true)" \
    start_group "$(run_dir)/logs/browser-driver.log" "$(run_dir)" node "$SKILL_DIR/scripts/browser-server.mjs")"
  track_group BROWSER_PGID "$pgid"
  state_set DRIVER_URL "http://127.0.0.1:$port"
  wait_http "http://127.0.0.1:$port/health" 60 "$pgid" \
    || { tail -20 "$(run_dir)/logs/browser-driver.log" >&2; die "browser driver did not start on $port"; }
  log "browser driver up ($channel, http://127.0.0.1:$port; console errors -> logs/browser-console.log)"
}

# vub launch [--browser-only]
# --browser-only starts just the browser (no dev server), e.g. to drive a Docker container or an
# exported app. Otherwise starts vite dev too and waits until the wizard renders.
cmd_launch() {
  require_playwright
  local browser_only=0
  [ "${1:-}" = "--browser-only" ] && browser_only=1
  if [ -f "$CURRENT_FILE" ]; then
    local current
    current="$(cat "$CURRENT_FILE")"
    { VUB_RUN="$current" group_is_ours VITE_PGID || VUB_RUN="$current" group_is_ours BROWSER_PGID; } \
      && die "run $current is still live for this checkout; 'vub cleanup' it first"
  fi
  ensure_run
  local id
  id="$(run_id)"
  if [ "$browser_only" = "1" ]; then
    start_browser
    log "READY (browser only) run=$id evidence=$(evidence_dir)"
    printf '%s\n' "$id"
    return
  fi
  [ -d "$BUILDER_DIR/node_modules/.bin" ] || die "repo deps missing; run 'vub setup'"
  local port="${VUB_PORT:-}" pgid url
  [ -n "$port" ] || port="$(free_port)"
  port_in_use "$port" && die "port $port is already in use by a process this run did not start"
  url="http://127.0.0.1:$port/"
  log "run $id: starting vite dev on $url (log: $(run_dir)/logs/vite.log)"
  # Never open the user's own browser, even if the builder's vite config starts asking for it.
  pgid="$(start_group "$(run_dir)/logs/vite.log" "$BUILDER_DIR" \
    env BROWSER=none ./node_modules/.bin/vite --no-open --port "$port" --strictPort --host 127.0.0.1)"
  track_group VITE_PGID "$pgid"
  state_set APP_PORT "$port"
  state_set APP_URL "$url"
  wait_http "$url" 180 "$pgid" || { tail -30 "$(run_dir)/logs/vite.log" >&2; die "vite did not answer 200 on $url"; }
  start_browser
  # Ready = the wizard rendered. The first load pre-bundles deps and can take a few minutes.
  browser_cmd open / --timeout 300000 >/dev/null \
    || { tail -30 "$(run_dir)/logs/vite.log" >&2; die "first page load of $url failed"; }
  browser_cmd wait --role "$READY_ROLE" --name "$READY_NAME" --timeout 300000 \
    || { tail -30 "$(run_dir)/logs/vite.log" >&2; die "app served HTML but the wizard never rendered"; }
  log "READY run=$id app=$url evidence=$(evidence_dir)"
  printf '%s\n' "$id"
}

# Each check prints PASS/FAIL/INFO; any FAIL makes doctor exit 1.
cmd_doctor() {
  local failures=0 id
  id="$(run_id)"
  check() { if eval "$2"; then echo "PASS  $1"; else echo "FAIL  $1"; failures=$((failures + 1)); fi; }
  info() { echo "INFO  $1"; }
  [ -f "$(state_file)" ] || die "run $id has no state file"
  info "run $id ($(run_dir))"
  local head_now head_launch
  head_now="$(git -C "$REPO_ROOT" rev-parse --short HEAD)"
  head_launch="$(state_get GIT_HEAD || echo none)"
  check "checkout HEAD $head_now matches launch HEAD $head_launch" '[ "$head_now" = "$head_launch" ]'
  local vite_pgid port url
  vite_pgid="$(state_get VITE_PGID || true)"; port="$(state_get APP_PORT || true)"; url="$(state_get APP_URL || true)"
  if [ -n "$vite_pgid" ]; then
    check "vite process group $vite_pgid alive and started by this run" 'group_is_ours VITE_PGID'
    check "port $port owned by our vite group" 'port_owned_by "$port" "$vite_pgid"'
    check "$url serves the builder index.html" 'curl -sf "$url" | grep -q "<div id=\"root\">"'
  else
    info "no dev server in this run (vub launch --browser-only or docker-only)"
  fi
  local driver
  driver="$(state_get DRIVER_URL || true)"
  if [ -n "$driver" ]; then
    check "browser driver $driver answers" 'curl -sf "$driver/health" >/dev/null'
    if curl -sf "$driver/health" >/dev/null; then
      local tab
      tab="$(browser_cmd url 2>&1)"
      info "active tab: $tab"
      check "browser ($(state_get BROWSER_CHANNEL)) reaches the internet (Sourcify, needed to load contracts)" \
        'browser_cmd eval "fetch(\"https://sourcify.dev/\",{mode:\"no-cors\",signal:AbortSignal.timeout(8000)}).then(()=>\"ok\")" --timeout 10000 >/dev/null 2>&1'
      if [ -n "$vite_pgid" ] && [ "${tab#"$url"}" != "$tab" ]; then
        check "builder wizard rendered in the tab ('Load Contract' step visible)" \
          'browser_cmd wait --text "Load Contract" --timeout 5000 >/dev/null 2>&1'
      fi
    fi
  fi
  info "package resolution: $(cd "$REPO_ROOT" && ./node_modules/.bin/oz-ui-dev status --project "$REPO_ROOT" 2>/dev/null | tail -n +2 | tr -s ' ' | paste -sd ';' -)"
  local exported_pgid docker_id
  exported_pgid="$(state_get EXPORTED_PGID || true)"
  [ -n "$exported_pgid" ] && check "exported app server group $exported_pgid ours and serving $(state_get EXPORTED_URL)" \
    'group_is_ours EXPORTED_PGID && curl -sf "$(state_get EXPORTED_URL)" >/dev/null'
  docker_id="$(state_get DOCKER_CONTAINER || true)"
  [ -n "$docker_id" ] && check "docker container ${docker_id:0:12} running on $(state_get DOCKER_URL)" \
    '[ "$(docker inspect -f "{{.State.Running}}" "$docker_id" 2>/dev/null)" = true ]'
  [ "$failures" -eq 0 ] && echo "doctor: OK" || { echo "doctor: $failures check(s) failed"; return 1; }
}
