# Recipe: build and run the production Docker image

The repo's `Dockerfile` builds the whole monorepo (`pnpm install --frozen-lockfile`, `pnpm build`) and serves `apps/builder/dist` on port 3000 with `serve dist -l 3000 --config /opt/server/serve.json` (config in `docker/serve/serve.json`): app routes fall back to `index.html` with `no-cache`, hashed `/assets/*` files get a one-year `immutable` cache, and a missing file (e.g. `/assets/x.js`) returns the 404 page with `no-store`, never `index.html`. Use this after any change to `Dockerfile`, `.dockerignore`, `pnpm-lock.yaml`, `package.json` engines/`packageManager`, or the build scripts.

Proven on 2026-12-02 at 90841c045: build (about 2 minutes with warm layer cache), `/` and a deep route both 200, wizard loaded the Sepolia reference contract inside the container, cleanup removed container and image.

## Steps

1. **Build** from a clean file list (tracked plus untracked-but-not-ignored files, streamed as the context):

   Building is heavy: run it through the workspace's heavy-run queue if there is one.

   ```bash
   vub docker build                                   # tag vub-ui-builder:<run-id>
   vub docker build -- --build-arg VITE_EXPORT_ENV=staging   # extra docker build args after --
   ```

   Ready when the command returns 0. Evidence: `evidence/docker/build.log` (full `--progress=plain` log) and `evidence/docker/image-inspect.json`. A clean build takes several minutes; most of it is `pnpm install` and `vite build` inside the image.

   `vub docker build` reuses the active run, or starts an empty one when no `vub launch` is live, so a Docker-only check needs no dev server.

2. **Run** on a free localhost port:

   ```bash
   vub docker run        # prints http://127.0.0.1:<port>/
   ```

3. **Prove it serves the app**, not just HTTP 200:

   ```bash
   vub launch --browser-only                                        # browser only, same run
   url=$(vub status | sed -n "s/^DOCKER_URL=//p")
   curl -s -o /dev/null -w '%{http_code}\n' "$url"                 # 200
   curl -s -o /dev/null -w '%{http_code}\n' "${url}some/deep/route"  # 200 (SPA fallback)
   curl -s -o /dev/null -w '%{http_code}\n' "${url}assets/index-deadbeef.js"  # 404 (files never fall back)
   vub browser open "$url"
   vub browser wait --role button --name "Ethereum (EVM)" --timeout 120000
   vub browser screenshot --out docker/app.png
   vub browser snapshot --out docker/app.aria.txt
   ```

   Then drive at least the wizard's **Pick the network** and **Load a verified contract** steps against the container (see `features/build-wizard.md`; `vub browser open "$url"` replaces `open /`), because a bundle can serve `index.html` and still fail at runtime (missing chunk, WASM MIME type).

4. **Stop** as soon as the check is done: `vub docker stop` saves `evidence/docker/container.log` and removes the container. `vub cleanup` also removes the image unless `VUB_KEEP_IMAGE=1`.

## Gotchas

- `.dockerignore` does not exclude `apps/builder/.env`, `.pnpm-store/`, local tool state or `exports/`. A plain `docker build .` from a dev checkout copies them; Vite reads `apps/builder/.env` during `pnpm build`, so any `VITE_APP_CFG_SERVICE_*_API_KEY` it holds can end up in the public bundle. `vub docker build` avoids this by sending only `git ls-files -co --exclude-standard`. If you must reproduce `docker build .` exactly, do it from a fresh clone.
- API keys reach the real image only through BuildKit secrets (`--secret id=etherscan_api_key,src=...`). Without them the build logs `Warning: Building without Etherscan API key`; that is expected locally.
- The image is linux/amd64 or arm64 depending on the host. On Apple silicon the build runs natively as arm64, so native-module issues specific to amd64 CI runners are not covered.
- The container listens on 3000 inside; `vub docker run` maps it to a random free `127.0.0.1` port so it never collides with another run.
