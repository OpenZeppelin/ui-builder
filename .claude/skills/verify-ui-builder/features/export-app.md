# Export an app

From the `Complete` step, `Export` downloads a ZIP containing a standalone Vite + React app for the configured form (`<function>-<type>-form.zip`). The user unzips it, runs `pnpm install` and `pnpm build` (or `pnpm dev`), and gets a working form with wallet connection for the chosen network. This is UI Builder's critical feature: a proof covers the download, the ZIP contents, a real install and production build, and the built app rendering the form.

## Sub-features

- `export-zip` downloads the ZIP from the Complete step.
- `export-contents` the ZIP holds `package.json`, `.npmrc`, `pnpm-workspace.yaml`, `vite.config.ts`, `index.html`, `src/App.tsx`, `src/main.tsx`, `src/components/GeneratedForm.tsx`, styles and `public/app.config.json.example`.
- `export-install` `pnpm install` resolves the published `@openzeppelin/ui-*` and `@openzeppelin/adapter-evm` versions pinned in the exported `package.json`.
- `export-build` `pnpm build` (`tsc && vite build`) produces `dist/`.
- `export-run` the built app, served by `vite preview`, renders the customized form and a wallet connect control.

## How to get to it (user POV)

- Finish the wizard to `Complete` and choose `Export` above the preview (not the sidebar `Export`, which saves configurations as JSON).

## Driving it with vub

Preconditions:

- The wizard is on `Complete` for the `VUB Proof Form` (run `build-wizard.md` to its end), and `vub doctor` is OK.
- npm registry reachable from the shell (the exported app installs published packages).

- **Download the ZIP.** Run `vub browser download --role button --name Export --exact --within main --out export-app --timeout 180000`. It prints the saved path, e.g. `<evidence>/export-app/inputstring-string-form.zip`. Capture `vub browser screenshot --out export-app/01-complete.png` before and `export-app/02-after-export.png` after.
- **Inspect the ZIP.** Run `unzip -l <zip> > <evidence>/export-app/zip-files.txt` and `unzip -p <zip> package.json`. `package.json` names the function (`"description": "Transaction form for inputString_string"`), pins `@openzeppelin/adapter-evm` and `@openzeppelin/ui-*` ranges, and has `"build": "tsc && vite build"`. `src/components/GeneratedForm.tsx` contains the form title `VUB Proof Form` and field label `Message`: `unzip -p <zip> src/components/GeneratedForm.tsx | grep -c "VUB Proof Form"` prints at least `1`.
- **Stop the builder dev server.** It is no longer needed: `vub cleanup`. The ZIP survives in the old run's evidence.
- **Install and build the exported app** (heavy: wrap in the workspace's heavy-run queue if it has one). Run `vub exported build <zip>`. It starts a new run, unzips into its `scratch/exported/<name>/` (outside the monorepo), runs `pnpm install --no-frozen-lockfile` and `pnpm build`, and keeps `install.log`, `build.log`, `package.json`, `files.txt`, `dist-files.txt` and a copy of the ZIP under `evidence/exported/<name>/`. Success prints `exported app built: .../dist (<n> files)`.
- **Serve and open it.** Run `vub launch --browser-only`, then `url=$(vub exported serve)` and `vub browser open "$url" --timeout 120000`.
- **Prove the app renders the form.** Run `vub browser wait --role heading --name "VUB Proof Form" --timeout 60000` and `vub browser wait --role textbox --name "Message"`. Capture `vub browser snapshot --out exported/app.aria.txt` and `vub browser screenshot --out exported/app.png --full`. Check `logs/browser-console.log` for `[pageerror]` lines; a page error on load is a failure even when the form shows.
- **Clean up.** `vub cleanup` stops the preview server and the browser and deletes `scratch/` (the unpacked app and its `node_modules`); the evidence and logs stay.

## Gotchas

- **Stellar export is broken on `main`:** generating a Stellar app through the export CLI fails in Node on a CommonJS named import from `@stellar/freighter-api`. Not re-verified through the browser by this skill. Record the exact error if you try; do not fix it under a verification run.
- **Midnight export is broken on `main`:** the generated `vite.config.ts` contains `],,` (a stray comma from the ecosystem-specific config generation in `apps/builder/src/export/assemblers/addCoreTemplateFiles.ts`), so the exported app does not build.
- Exported dependency versions come from `apps/builder/src/export/versions.ts` (`VITE_EXPORT_ENV` unset = `production`), not from what the builder itself runs. The exported app can use a newer adapter major than the builder (for example builder `adapter-evm` 5.x, export `^6.1.0`). Local adapter or UI kit changes are not in a browser export; see `../recipes/local-packages.md`.
- The ZIP carries its own `pnpm-workspace.yaml` and `.npmrc` (`public-hoist-pattern` for wallet deps, `allowBuilds`). Installing it inside the monorepo would still be wrong for other package managers; `vub exported build` always unpacks outside the repo.
- `pnpm install` has no lockfile to honor; `--no-frozen-lockfile` keeps it from failing when `CI=true` is set. A user's plain `pnpm install` behaves the same.
- Install time is dominated by the network and wallet dependencies; expect several minutes.
- The sidebar also has a button named `Export` (configuration JSON). Without `--within main` the download command fails with a strict-mode error listing both.
- `Execute Transaction` needs a wallet; the exported app's connect button is the end of what this harness proves.
