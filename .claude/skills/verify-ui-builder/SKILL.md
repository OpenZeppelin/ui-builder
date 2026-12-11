---
name: verify-ui-builder
description: Drive the real OpenZeppelin UI Builder web app (apps/builder) like a user and capture evidence - launch the Vite dev server with a headless browser, walk the wizard (blockchain/network, load contract, pick function, customize, export), install/build/serve the exported app, export/import saved Contract UIs, run against local adapter/UI kit packages, and build/run the Docker image. Use to prove a UI Builder change works in the real app, not just in unit tests.
---

# Verify UI Builder

UI Builder is a client-only React/Vite SPA (`apps/builder`) that turns a smart-contract function into a form and exports it as a standalone Vite app (ZIP). There is no backend or database: saved Contract UIs live in the browser's IndexedDB, and contracts are read from public RPCs and explorers (Sourcify, Etherscan). This skill drives it with Playwright through one helper, `vub`.

```bash
vub() { bash .claude/skills/verify-ui-builder/scripts/vub "$@"; }   # run from the repo root (any worktree)
```

Every command below is `vub <command>`; `vub help` lists them. The helpers are invoked through `bash`/`node` on purpose: the repo's pre-commit hook (`scripts/check-file-modes.cjs`) strips the executable bit from every tracked file outside `.husky/`. To drive a different checkout (for example a PR worktree that does not contain this skill yet) with this copy, `export VUB_REPO_ROOT=<that checkout's root>` for every command of the run (the run is keyed to that root).

## Workspace rules first

- **Builds and installs go through the workspace's heavy-run queue when it has one** (`pnpm install`, `vub exported build`, `vub docker build`). A wrapper cannot see the `vub` shell function, so pass the script: `<queue-wrapper> bash .claude/skills/verify-ui-builder/scripts/vub exported build <zip>`. Do not wrap the dev server, the browser or a drive session in it: run those outside, and `vub cleanup` as soon as the check is done.
- **Never drive an instance you did not launch.** Runs are keyed to the checkout; `vub` refuses a second live run in the same checkout, picks free ports and checks it owns them. Two checkouts can run side by side.
- `.cursor/rules/*.mdc` hold the repo's coding and styling rules (tech stack, forms, Tailwind, UI design system). Read them when a verification turns into a code fix; this skill does not repeat them.

## Launch

```bash
vub setup      # once per machine: npm ci of the Playwright pinned in scripts/playwright into ~/.cache/verify-ui-builder (no repo deps change)
vub launch     # prints the run id; 1-5 minutes on the first page load
```

`launch` starts `apps/builder/node_modules/.bin/vite --port <free> --strictPort --host 127.0.0.1` in its own process group, waits for HTTP 200, starts the browser driver (`scripts/browser-server.mjs`: one Playwright persistent context for the whole run, controlled over HTTP on 127.0.0.1), opens the app and waits until the ecosystem button `Ethereum (EVM)` renders. It prints `READY run=<id> app=<url> evidence=<dir>` on stderr. Ready means the SPA rendered with its adapters, not just that Vite answered; Vite pre-bundles dependencies on the first page load, which is the slow part.

The browser is the installed Google Chrome when `/Applications/Google Chrome.app` exists, else Playwright's bundled Chromium; force one with `VUB_BROWSER_CHANNEL=chrome|chromium`. `VUB_HEADED=1` shows the window.

`vub` never opens the system browser: the builder's dev server and the exported app's `vite preview` both start with `--no-open` and `BROWSER=none`, and the driver's browser is headless unless `VUB_HEADED=1`. Drive pages with `vub browser`; do not open them with `open <url>` or Vite's `--open`.

Preconditions: repo deps installed (`pnpm install` at the repo root; `vub setup` checks). `pnpm build` is **not** needed for the dev server now that the adapter packages live in their own repo. No API keys needed: without Etherscan keys in `apps/builder/.env`, EVM ABIs load from Sourcify.

`launch --browser-only` starts just the browser, to drive an exported app or a Docker container without a dev server.

Run layout (`vub status`, `vub evidence`): `~/.cache/verify-ui-builder/runs/<run-id>/` with `state.env` (process groups, ports, URLs), `logs/` (`vite.log`, `browser-driver.log`, `browser-console.log` with every console error/warning and page error, `exported-preview.log`), `evidence/` and `scratch/` (browser profile, unpacked exported apps). Override the root with `VUB_HOME`.

## Doctor

```bash
vub doctor     # read-only; exit 1 if any FAIL
```

Checks: checkout HEAD equals the HEAD at launch; the Vite process group is alive and owns its port; the URL serves the builder `index.html`; the browser driver answers; **the browser can reach the internet** (fetches `https://sourcify.dev/`, needed to load contracts); the tab shows the wizard; package resolution (`oz-ui-dev status`: published vs local adapter/UI kit packages); and, when present, the exported-app server and Docker container. Run it first, after anything surprising, and after every failed drive. A wedged UI on a healthy process: `vub browser open /`; if that does not help, `cleanup` and `launch` again.

## Drive

`vub browser <command>` acts on the run's active tab; state persists between commands because the driver owns the browser for the whole run. Locators are Playwright's user-facing ones:

```bash
vub browser open /                                          # relative to the app URL; absolute URLs work too
vub browser snapshot                                        # ARIA tree on stdout: discover names before acting
vub browser click --role button --name Next --exact         # --nth N picks one of several matches
vub browser fill --role textbox --name "Contract Address" --value 0x...   # also --label, --placeholder, --text, --testid, --css
vub browser wait --text "Contract loaded" --timeout 90000   # waits for a VISIBLE match; --state detached|hidden
vub browser download --role button --name Export --exact --within main --out export-app   # --within ROLE scopes the search
vub browser upload --css 'input[type=file]' --file ./contract-uis.json
vub browser snapshot --out wizard/step2.aria.txt            # files land under evidence/
vub browser screenshot --out wizard/step2.png [--full]
vub browser eval '<expression>'                             # read-only observation (bounded by --timeout)
```

Full list: header of `scripts/lib/browser-commands.mjs`.

To script a journey, use bash with a function, not a string variable (zsh does not word-split `$B`), and read paths from `vub status` rather than `vub evidence | head -1`, which dies of SIGPIPE under `pipefail`:

```bash
bash -eu <<'EOF'
vub() { bash .claude/skills/verify-ui-builder/scripts/vub "$@"; }; B() { vub browser "$@"; }
E="$(vub status | sed -n 's/^dir: //p')/evidence"
B wait --role button --name "Ethereum (EVM)"
B snapshot --out wizard/01.aria.txt
EOF
```

Exported apps and Docker:

```bash
vub exported build <zip>     # unzip outside the repo, pnpm install + pnpm build; logs in evidence/exported/<app>/
vub exported serve | stop    # vite preview of the production build; serve prints its URL
vub docker build [-- <docker build args>] | run | stop   # see recipes/docker-image.md
```

Feature recipes with exact handles: [`features/README.md`](features/README.md). Runtime variants: [`recipes/local-packages.md`](recipes/local-packages.md) (local adapter/UI kit packages) and [`recipes/docker-image.md`](recipes/docker-image.md) (production image).

## Evidence

Everything goes under the run's `evidence/` (`vub evidence` prints the dir and its files). Name files `<feature>/<step>.{png,aria.txt}`.

Proof standards:

- Exercise the real user path: clicks and typing in the wizard, the real `Export` download, a real `pnpm install && pnpm build` of that ZIP. Never call stores or hooks, and never use the export CLI's vitest path to stand in for a UI step.
- Capture the action and the resulting state: an ARIA snapshot and a screenshot before and after the step that matters, not only the final screen.
- Verify side effects alongside the screen: the downloaded ZIP and its file list and contents, the exported app's install/build logs and `dist/`, the configuration JSON the sidebar `Export` writes, IndexedDB record counts and entries that survive a reload, the Docker image inspect and container log.
- Check `logs/browser-console.log` for `[pageerror]` lines in the window you drove; an uncaught page error is a finding even when the screen looks right.
- No mocks: the only external systems are public RPCs, explorers and npm, and the proof goes through them. If one is down, report the feature as blocked with the failing URL instead of substituting a fixture.
- Wallet connection and transaction sending need a wallet extension; this harness has none. Prove up to the rendered form and its wallet connect control, and say execution was not covered.

## Cleanup

```bash
vub cleanup
```

Stops exactly what this run started (exported-app server, Docker container and image (`VUB_KEEP_IMAGE=1` keeps the image), browser driver, then Vite), each by its recorded process group or container ID, never by name. Before killing a group it checks the group is still the one this run started (the leader's recorded start time); a recycled group ID is reported and left alone. It then forgets the recorded IDs, deletes `scratch/`; clears the checkout's current-run pointer; and reports how many evidence and log files remain. `evidence/` and `logs/` survive at `~/.cache/verify-ui-builder/runs/<run-id>/`. Run cleanup after every failed attempt too, then `launch` again. Delete old run folders by hand when their evidence is no longer needed.

## Helpers

- `scripts/vub`: the only entry point (bash). Sources `scripts/lib/{common,app,exported,docker}.sh`.
- `scripts/browser-server.mjs`: the per-run browser driver `vub launch` starts. It listens on 127.0.0.1 only and accepts a command only with the right `Host`, `Content-Type: application/json` and the run's random token (`DRIVER_TOKEN` in the `0600` `state.env`), because pages the browser visits can send requests to localhost; every `--out` must stay inside the run's `evidence/`. `scripts/browser.mjs`: the client behind `vub browser`. `scripts/lib/browser-commands.mjs`: the command vocabulary both share. Do not call the `.mjs` files directly; they need the environment `vub` sets.

## Gotchas

- **A per-app firewall can silently cut the browser off.** On a machine running LuLu, Playwright's bundled "Google Chrome for Testing" gets `net::ERR_NAME_NOT_RESOLVED` / `Failed to fetch` for every external host while localhost works, so contracts never load (`RPC Provider Unavailable`, `signal is aborted without reason`). `vub` prefers the installed Google Chrome for this reason; doctor's internet check catches it.
- **The page reloads itself once when Vite discovers a new dependency** (first EVM network selection on a fresh `apps/builder/node_modules/.vite` cache). See `features/build-wizard.md`.
- `pnpm` prints `The "pnpm" field in package.json is no longer read by pnpm` on every call (pnpm 11); harmless here.
- `~/dev/.editorconfig` (tabs) can leak into worktrees and make Prettier/ESLint report false failures; not an app problem.
- Stellar and Midnight exports are broken on `main` (see `features/export-app.md`); EVM is the export path to prove.

Keep this skill honest as the app changes with the maintain-verification-skill loop (`/maintain-verification-skill`).
