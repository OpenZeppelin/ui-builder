# Recipe: run the builder against LOCAL adapter / UI kit packages

Use this when an upstream change in `openzeppelin-adapters` (`@openzeppelin/adapter-*`, `@openzeppelin/adapters-vite`) or `openzeppelin-ui` (`@openzeppelin/ui-*`) must be proven in UI Builder before it is published. The builder then runs the locally built packages; every feature recipe in `features/` applies unchanged on top.

Status: documented from `package.json`, `.pnpmfile.cjs`, `.openzeppelin-dev.json` and `docs/LOCAL_DEVELOPMENT.md`; the read-only `oz-ui-dev status` step is proven. The switch itself (step 2) mutates the checkout's install and was not part of the skill's proof run. Prove it on first use and fix this file if it drifts.

## Steps

1. **Check where the sibling repos are.** The scripts default to `../openzeppelin-ui` and `../openzeppelin-adapters` relative to the checkout root. In a worktree (for example under `.maestri/floors/<name>/`) that default points at the wrong folder, so pass absolute paths. Read-only check:

   ```bash
   ./node_modules/.bin/oz-ui-dev status --project "$PWD"
   ```

   It prints the path each family would resolve to and `manifest not generated` while the checkout still uses published packages.

2. **Switch to local packages** (heavy: builds the sibling repo, packs tarballs into `.packed-packages/local-dev`, reinstalls this checkout):

   ```bash
   LOCAL_ADAPTERS_PATH=/abs/path/openzeppelin-adapters pnpm dev:adapters:local   # adapters only
   LOCAL_UI_PATH=/abs/path/openzeppelin-ui pnpm dev:uikit:local                   # UI kit only
   LOCAL_UI_PATH=/abs/ui LOCAL_ADAPTERS_PATH=/abs/adapters pnpm dev:local          # both
   ```

   Local adapter majors can be ahead of what the builder pins (for example adapters 6.x/7.x vs `^5`/`^4` in `apps/builder/package.json`) and can need a newer `@openzeppelin/ui-components` than the builder pins. If the install reports unmet peers, switch both families (`pnpm dev:local`) rather than editing `package.json`.

3. **Confirm the switch.** `oz-ui-dev status --project "$PWD"` now lists generated manifests, and `ls -l apps/builder/node_modules/@openzeppelin/adapter-evm` resolves into the pnpm store entry built from `.packed-packages/local-dev` tarballs. `pnpm check-adapter-peers` flags a UI kit older than the adapters require.

4. **Run the normal journey.** `vub launch`, `vub doctor` (its `package resolution` line shows the local paths), then any feature recipe. Record in the evidence which local commit was packed: `git -C /abs/path/openzeppelin-adapters rev-parse --short HEAD`.

5. **Switch back** before you finish, so the checkout is not left on unpublished code:

   ```bash
   pnpm dev:npm
   git status --porcelain   # must not show pnpm-lock.yaml or package.json changes
   ```

## Gotchas

- Apps exported from the browser use `VITE_EXPORT_ENV` (unset in dev, so `production`): their `package.json` pins the **published** adapter and UI kit versions, not the local ones. An exported app proves the generated code and config, not the local package code. To exercise local packages inside an exported app, use the export CLI (`pnpm export-app export --env local` or `--env packed`; see `apps/builder/src/export/cli/README.md`).
- The local switch reinstalls `node_modules` for the whole checkout. Run it under the workspace's heavy-run lock if one exists, and never while another agent drives a dev server from the same checkout.
- After rebuilding a sibling package, re-run the same `dev:*:local` command; Vite does not pick up a rebuilt tarball on its own. Restart the run (`vub cleanup`, `vub launch`).
