# Recipe: build and run the production Docker image

The repo's `Dockerfile` builds the whole monorepo (`pnpm install --frozen-lockfile`, `pnpm build`) and serves `apps/builder/dist` on port 3000 with [static-web-server](https://static-web-server.net/) on a `scratch` base (no shell, node or package manager), as user 65534, configured by `docker/static-web-server.toml`: app routes (last path segment without a dot) fall back to `index.html` with `no-cache`, hashed `/assets/*` js, css and wasm get `public, max-age=31536000, immutable`, the files copied from `apps/builder/public` get `no-cache`, and everything else, including a missing file's 404 (e.g. `/assets/x.js`, never `index.html`), gets `no-store`. The served-file headers rely on static-web-server 2.44.3 matching a served file as `<path>/<file name>` (see the comments in the toml); if that matching changes, every response falls back to `no-store`, so step 3 checks that a real asset is still `immutable`. Use this after any change to `Dockerfile`, `docker/static-web-server.toml`, `.dockerignore`, `pnpm-lock.yaml`, `package.json` engines/`packageManager`, or the build scripts.

Proven on 2026-12-04 on the static-web-server runtime (based on 53fa62444): build (about 2 minutes with warm layer cache, 45 MB image), `GET`/`HEAD /` and a deep route 200, a missing `/assets/*.js` 404, wizard loaded the Sepolia reference contract inside the container, Midnight `.wasm` files loaded with `application/wasm`, cleanup removed container and image.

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
   curl -s -o /dev/null -I -w '%{http_code}\n' "$url"              # 200 (HEAD /, the load balancer health check)
   curl -s -o /dev/null -w '%{http_code}\n' "${url}some/deep/route"  # 200 (SPA fallback)
   curl -s -o /dev/null -w '%{http_code}\n' "${url}assets/index-deadbeef.js"  # 404 (files never fall back)
   curl -s -o /dev/null -D - "${url}assets/index-deadbeef.js" | grep -i '^cache-control'  # no-store
   asset=$(curl -s "$url" | grep -o '/assets/index-[^"]*\.js' | head -1)
   curl -s -o /dev/null -D - "${url}${asset#/}" | grep -i '^cache-control'  # public, max-age=31536000, immutable
   vub browser open "$url"
   vub browser wait --role button --name "Ethereum (EVM)" --timeout 120000
   vub browser screenshot --out docker/app.png
   vub browser snapshot --out docker/app.aria.txt
   ```

   Then drive at least the wizard's **Pick the network** and **Load a verified contract** steps against the container (see `features/build-wizard.md`; `vub browser open "$url"` replaces `open /`), because a bundle can serve `index.html` and still fail at runtime (missing chunk, WASM MIME type).

4. **Stop** as soon as the check is done: `vub docker stop` saves `evidence/docker/container.log` and removes the container. `vub cleanup` also removes the image unless `VUB_KEEP_IMAGE=1`.

## Gotchas

- `vub docker build` sends only `git ls-files -co --exclude-standard` as the build context, so ignored files never reach the image. A plain `docker build .` sends the whole checkout minus `.dockerignore`, which excludes `**/.env*` (except `.env.example`), `node_modules`, `dist`, `exports` and local tool state; any other untracked file in a dev checkout is copied, so reproduce `docker build .` exactly from a fresh clone.
- API keys reach the real image only through BuildKit secrets (`--secret id=etherscan_api_key,src=...`). Without them the build logs `Warning: Building without Etherscan API key`; that is expected locally.
- The image is linux/amd64 or arm64 depending on the host. On Apple silicon the build runs natively as arm64, so native-module issues specific to amd64 CI runners are not covered.
- The image has no shell: `docker exec <id> sh` fails, so inspect files with `docker cp` or `docker export`. The container listens on 3000 inside; `vub docker run` maps it to a random free `127.0.0.1` port so it never collides with another run.
