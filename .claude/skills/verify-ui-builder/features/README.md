# UI Builder verification map

This directory is the maintained source for verifying the user-facing behavior of UI Builder (`apps/builder`). Read this index before driving the app, then use the matching feature file as the recipe. Harness: `vub` from `../SKILL.md`.

## Baseline preconditions

- Repo deps installed (`pnpm install` at the repo root) and `vub setup` done once.
- A run launched by you: `vub launch` printed `READY`, and `vub doctor` reports `doctor: OK`.
- Fresh browser profile per run, so IndexedDB starts empty: no saved Contract UIs, the sidebar shows only `New Contract UI`, `Address Book`, `Import`.
- Network access to the public EVM RPC for Ethereum Sepolia, to Sourcify (or Etherscan with a key in `apps/builder/.env`), and to the npm registry (exported apps install published packages).
- Reference contract for EVM journeys: Ethereum Sepolia `0x753E2CFc06cF3bD485B846238828a9DA543BFF41` (the example in `apps/builder/docs/deeplinks.md`).

## Driving conventions

- `vub() { bash .claude/skills/verify-ui-builder/scripts/vub "$@"; }`, run from the repo root. All browser steps go through `vub browser`.
- Prefer ARIA roles and accessible names (`--role button --name ...`) or visible text over CSS. Run `vub browser snapshot` to discover a name before guessing.
- Start each recipe from the state its `Preconditions:` names. `vub browser open /` returns to the wizard; saved Contract UIs persist until `vub cleanup` deletes the profile.
- Wait on visible state (`vub browser wait ...`), never on fixed sleeps: contract loading and export depend on the network.

## Proof and skip reporting

- Capture the user action and the resulting state: an ARIA snapshot and a screenshot per key step, under `evidence/<feature>/`.
- Side effects need their own proof: the downloaded file (ZIP or JSON) and its contents, the exported app's install/build logs, records surviving a page reload.
- Record the feature ID and entry point with every artifact (file names do this: `export-app/zip-files.txt`).
- Report an unreachable path with the attempted command and the unmet precondition (for example an RPC or explorer outage, with the URL).
- Do not report a skipped entry point as verified through a different path.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the user-visible behavior, then exactly four H2 sections in this order: `Sub-features`, `How to get to it (user POV)`, `Driving it with vub`, `Gotchas`. The driving section starts with `Preconditions:` and pairs each user action with an exact command and its observable result.

## Features

- [Build a form with the wizard](./build-wizard.md) covers blockchain/network selection, loading an EVM contract, choosing a function, customizing the form and the Complete step preview.
- [Export an app](./export-app.md) covers the `Export` ZIP download and installing, building and serving the exported EVM app; Stellar/Midnight export gaps are listed.
- [Saved Contract UIs (storage)](./contract-ui-storage.md) covers autosave to the sidebar, reload persistence, rename/duplicate/delete, and JSON export/import of configurations.
- [Deep links](./deep-links.md) covers opening the builder with `?ecosystem=&networkId=&address=` so the network and contract load without clicking.

## Proof log

| Date | Commit | Feature | Result |
| --- | --- | --- | --- |
| 2026-12-02 | 90841c045 | build-wizard (EVM Sepolia, `inputString`) + export-app (ZIP, install, build, serve) | pass; title-revert bug found (see `build-wizard.md` Gotchas) |
| 2026-12-02 | 90841c045 | recipes/docker-image.md (build, run, SPA fallback, wizard to `Contract loaded` in the container) | pass |
| 2026-12-02 | 90841c045 | contract-ui-storage (reload, export JSON, delete, import) and deep-links (`deeplink-full`, URL cleared) | pass, driven during skill discovery |

Add a row whenever a run proves or breaks a feature; `/maintain-verification-skill` uses this to see what has gone stale.

## Runtime variants (not features)

- [Local adapter / UI kit packages](../recipes/local-packages.md): run any recipe above against unpublished upstream packages.
- [Production Docker image](../recipes/docker-image.md): build the image, run it, and drive the served app.
