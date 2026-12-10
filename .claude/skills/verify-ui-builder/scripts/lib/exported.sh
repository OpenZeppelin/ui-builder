# vub exported build|serve: install, build and serve an app ZIP downloaded from the builder.
# The app is unpacked under the run's scratch dir, which lives outside the monorepo on purpose:
# inside it, pnpm would resolve the parent pnpm-workspace.yaml and the install would not be what a user gets.

cmd_exported() {
  local sub="${1:-}"
  shift || true
  case "$sub" in
    build) exported_build "$@" ;;
    serve) exported_serve "$@" ;;
    stop) exported_stop ;;
    *) die "usage: vub exported build <zip> | serve | stop" ;;
  esac
}

exported_build() {
  local zip="${1:-}" name dir evidence
  [ -f "$zip" ] || die "usage: vub exported build <path/to/downloaded.zip>"
  ensure_run
  name="$(basename "$zip" .zip)"
  dir="$(run_dir)/scratch/exported/$name"
  evidence="$(evidence_dir)/exported/$name"
  rm -rf "$dir" && mkdir -p "$dir" "$evidence"
  unzip -q "$zip" -d "$dir"
  cp "$zip" "$evidence/" 2>/dev/null || true   # keep the run's evidence self-contained
  # Exports may wrap everything in one top-level folder; build from wherever package.json is.
  [ -f "$dir/package.json" ] || dir="$(dirname "$(find "$dir" -maxdepth 2 -name package.json | head -1)")"
  [ -f "$dir/package.json" ] || die "no package.json in $zip"
  state_set EXPORTED_DIR "$dir"
  state_set EXPORTED_NAME "$name"
  cp "$dir/package.json" "$evidence/package.json"
  (cd "$dir" && find . -type f -not -path './node_modules/*' | sort) >"$evidence/files.txt"
  log "installing $name (log: $evidence/install.log)"
  (cd "$dir" && pnpm install --no-frozen-lockfile) >"$evidence/install.log" 2>&1 \
    || { tail -40 "$evidence/install.log" >&2; die "pnpm install failed for exported app $name"; }
  log "building $name (log: $evidence/build.log)"
  (cd "$dir" && pnpm build) >"$evidence/build.log" 2>&1 \
    || { tail -40 "$evidence/build.log" >&2; die "pnpm build failed for exported app $name"; }
  (cd "$dir" && find dist -type f | sort) >"$evidence/dist-files.txt"
  log "exported app built: $dir/dist ($(wc -l <"$evidence/dist-files.txt" | tr -d ' ') files)"
}

exported_serve() {
  local dir port url pgid
  dir="$(state_get EXPORTED_DIR || die 'build an exported app first: vub exported build <zip>')"
  [ -d "$dir/dist" ] || die "$dir/dist missing; run vub exported build first"
  group_is_ours EXPORTED_PGID && die "exported app already served at $(state_get EXPORTED_URL)"
  port="$(free_port)"
  url="http://127.0.0.1:$port/"
  # vite preview serves the production build, i.e. what the user deploys, not a dev bundle.
  # The export template sets server.open: true and preview inherits it, so without these the app
  # would open in the user's own browser. --no-open turns it off; --open false would not, since
  # vite reads "false" as a path and opens <url>/false. BROWSER=none is the backstop.
  pgid="$(start_group "$(run_dir)/logs/exported-preview.log" "$dir" \
    env BROWSER=none ./node_modules/.bin/vite preview --no-open --port "$port" --strictPort --host 127.0.0.1)"
  track_group EXPORTED_PGID "$pgid"
  state_set EXPORTED_URL "$url"
  wait_http "$url" 60 "$pgid" || { tail -20 "$(run_dir)/logs/exported-preview.log" >&2; die "exported app did not serve on $url"; }
  log "exported app serving at $url"
  printf '%s\n' "$url"
}

exported_stop() {
  stop_tracked EXPORTED_PGID "exported app server"
}
