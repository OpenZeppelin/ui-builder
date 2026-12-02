# Saved Contract UIs (storage)

Every form the user builds autosaves as a Contract UI in the browser's IndexedDB (database `UIBuilder`, table `contractUIs`) and appears under `Contract UIs` in the sidebar. From there the user reopens, renames, duplicates, exports or deletes one, exports all of them as a JSON file with the sidebar `Export`, and restores them on another machine with `Import`.

## Sub-features

- `storage-autosave` saves the wizard state as a sidebar entry titled with the form title.
- `storage-reload` keeps saved entries across a page reload.
- `storage-item-menu` offers `Rename`, `Duplicate`, `Export` and `Delete` per entry (`Open menu`).
- `storage-delete` removes an entry after the `Delete Contract UI` confirmation.
- `storage-export-all` downloads `contract-uis-<YYYY-MM-DD>.json` with `version`, `exportedAt` and `configurations`.
- `storage-import` restores entries from such a file through the `Import Contract UIs` dialog.

## How to get to it (user POV)

- Sidebar `Contract UIs` list (appears once one entry exists); each entry has an `Open menu` button.
- Sidebar `Export` button (only shown when at least one entry has meaningful content).
- Sidebar `Import` button, always shown.

## Driving it with vub

Preconditions:

- `vub doctor` is OK on a fresh run (empty IndexedDB).
- One saved entry titled `VUB Proof Form`: run `build-wizard.md` through **Customize the title**.

- **Autosave visible.** Run `vub browser snapshot`. The sidebar has `text: Contract UIs`, `heading "VUB Proof Form" [level=3]` and `button "Open menu"`.
- **Persists across reload.** Run `vub browser reload` and `vub browser wait --role heading --name "VUB Proof Form" --timeout 120000`. The entry is still listed.
- **Count records (side effect).** Run `vub browser eval 'new Promise(r=>{const q=indexedDB.open("UIBuilder");q.onsuccess=()=>{const t=q.result.transaction("contractUIs").objectStore("contractUIs").count();t.onsuccess=()=>r("contractUIs="+t.result)}})'`. It prints `contractUIs=1`. Read-only observation; never write IndexedDB this way.
- **Export all.** Run `vub browser download --role button --name Export --exact --nth 0 --out contract-ui-storage` (index 0 is the sidebar button; on the Complete step `--within main` picks the other one). It prints the saved `contract-uis-<date>.json`; its top-level keys are `version`, `exportedAt`, `configurations` (length 1).
- **Item menu.** Run `vub browser click --role button --name "Open menu"` and `vub browser snapshot --role menu`. It lists `menuitem` `Rename`, `Duplicate`, `Export`, `Delete`.
- **Delete.** Run `vub browser click --role menuitem --name Delete`. Dialog `Delete Contract UI` asks `Are you sure you want to delete "VUB Proof Form"?`. Run `vub browser click --role button --name Delete --exact --within dialog` and `vub browser wait --role heading --name "VUB Proof Form" --state detached --timeout 10000`. The count prints `contractUIs=0`.
- **Import.** Run `vub browser click --role button --name Import --exact`. Dialog `Import Contract UIs` shows `File requirements:` (JSON, valid export, max 200MB). Run `vub browser upload --css 'input[type=file]' --file <evidence>/contract-ui-storage/contract-uis-<date>.json` and `vub browser wait --role heading --name "VUB Proof Form" --timeout 15000`. The entry is back and the count prints `contractUIs=1`.
- **Proof.** Capture `vub browser snapshot --out contract-ui-storage/after-import.aria.txt` and `vub browser screenshot --out contract-ui-storage/after-import.png`, and keep the exported JSON.

## Gotchas

- Storage is per browser profile and origin. Each `vub launch` uses a new profile and a new port, so a run never sees another run's entries; do not expect entries from your own Chrome.
- The sidebar `Export` is hidden until an entry has meaningful content (a selected function or edits), so it is absent on a fresh profile.
- Two buttons are named `Export` on the Complete step (sidebar and the app export). Use `--nth 0` for the sidebar JSON export, `--within main` for the app ZIP.
- The file input is the hidden `input[type=file]` behind `Select file`; uploading to it imports immediately, there is no confirm button.
- `Rename` and `Duplicate` were seen in the menu but not driven in the skill's proof run; prove them before relying on these recipes.
