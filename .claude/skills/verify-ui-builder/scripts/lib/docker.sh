# vub docker build|run|stop: build the production image from the repo Dockerfile and serve it.
#
# The build context is the checkout's tracked + untracked-but-not-ignored files, streamed as a tar.
# `docker build .` from a dev checkout sends everything .dockerignore does not exclude: it keeps out
# **/.env* (except .env.example), node_modules, dist, exports and local tool state, but any other
# untracked file would still be copied. COPYFILE_DISABLE=1 stops macOS tar from adding ._* AppleDouble
# files (extended attributes), which would otherwise land in the image's dist.

cmd_docker() {
  local sub="${1:-}"
  shift || true
  command -v docker >/dev/null || die "docker CLI not found"
  case "$sub" in
    build) docker_build "$@" ;;
    run) docker_run ;;
    stop) docker_stop ;;
    *) die "usage: vub docker build [-- <extra docker build args>] | run | stop" ;;
  esac
}

docker_build() {
  [ "${1:-}" = "--" ] && shift
  ensure_run
  local tag evidence
  tag="vub-ui-builder:$(run_id | tr '[:upper:]' '[:lower:]' | tr -c 'a-z0-9_.\n-' '-')"
  evidence="$(evidence_dir)/docker"
  mkdir -p "$evidence"
  state_set DOCKER_IMAGE "$tag"
  log "building $tag from the clean git file list (log: $evidence/build.log)"
  (
    cd "$REPO_ROOT"
    git ls-files -z -co --exclude-standard | while IFS= read -r -d '' f; do
      [ -e "$f" ] && printf '%s\0' "$f"
    done | COPYFILE_DISABLE=1 tar --null -T - -cf - | docker build --progress=plain -t "$tag" -f Dockerfile "$@" -
  ) >"$evidence/build.log" 2>&1 || { tail -40 "$evidence/build.log" >&2; die "docker build failed"; }
  docker image inspect "$tag" >"$evidence/image-inspect.json"
  log "built $tag ($(docker image inspect -f '{{.Size}}' "$tag" | awk '{printf "%.0f MB", $1/1048576}'))"
}

docker_run() {
  local tag port url cid
  tag="$(state_get DOCKER_IMAGE || die 'no image in this run; vub docker build first')"
  cid="$(state_get DOCKER_CONTAINER || true)"
  [ -n "$cid" ] && docker inspect "$cid" >/dev/null 2>&1 && die "container ${cid:0:12} already running"
  port="$(free_port)"
  url="http://127.0.0.1:$port/"
  cid="$(docker run -d --name "vub-$(run_id)" -p "127.0.0.1:$port:3000" "$tag")"
  state_set DOCKER_CONTAINER "$cid"
  state_set DOCKER_URL "$url"
  wait_http "$url" 60 || { docker logs "$cid" >&2; die "container did not serve on $url"; }
  log "container ${cid:0:12} serving $tag at $url"
  printf '%s\n' "$url"
}

docker_stop() {
  local cid evidence
  cid="$(state_get DOCKER_CONTAINER || true)"
  evidence="$(evidence_dir)/docker"
  if [ -n "$cid" ] && docker inspect "$cid" >/dev/null 2>&1; then
    mkdir -p "$evidence"
    docker logs "$cid" >"$evidence/container.log" 2>&1 || true
    docker rm -f "$cid" >/dev/null && log "removed container ${cid:0:12}"
  fi
  state_unset DOCKER_CONTAINER
}

docker_remove_image() {
  local tag
  tag="$(state_get DOCKER_IMAGE || true)"
  if [ -n "$tag" ] && [ "${VUB_KEEP_IMAGE:-0}" != "1" ] && docker image inspect "$tag" >/dev/null 2>&1; then
    docker rmi "$tag" >/dev/null && log "removed image $tag (set VUB_KEEP_IMAGE=1 to keep it)"
    state_unset DOCKER_IMAGE
  fi
}
