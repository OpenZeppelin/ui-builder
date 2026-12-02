# Build a form with the wizard

The wizard turns one contract function into a form in five steps: `Select Blockchain`, `Load Contract`, `Select Function`, `Customize`, `Complete`. The user picks an ecosystem and network, enters a contract address (the ABI is fetched from Sourcify or Etherscan, or pasted), picks a writable function, edits the form's title, fields and execution method, and sees a live preview of the final form. Progress autosaves into the sidebar's `Contract UIs` list.

## Sub-features

- `wizard-network` selects an ecosystem and a network and auto-advances to `Load Contract`.
- `wizard-contract` loads a verified EVM contract by address (`Contract loaded`, `Source: Fetched`).
- `wizard-contract-abi` loads an unverified contract from a pasted ABI in `Contract ABI (Optional)`.
- `wizard-function` filters and selects a writable function.
- `wizard-customize` edits the form title (`General`), field label/type (`Fields`), execution method (`Execution Method`), wallet UI kit (`UI Kit`), with `Preview Form`.
- `wizard-complete` shows the final form preview with `Export`.
- `wizard-navigation` moves back and forth with `Back`/`Next` and the step pills.

## How to get to it (user POV)

- Open the app root `/`; the sidebar's `New Contract UI` is selected and step 1 shows the ecosystems.
- `New Contract UI` in the sidebar starts a fresh wizard from any state.
- A deep link pre-fills steps 1-2 (see `deep-links.md`).

## Driving it with vub

Preconditions:

- `vub doctor` reports `doctor: OK`, including `browser (...) reaches the internet`.
- The tab is on the app root with step 1 visible: `vub browser open /` then `vub browser wait --role button --name "Ethereum (EVM)"`.

- **Pick the network.** Filter to Sepolia by chain ID so exactly one row remains, then choose its `Select`. Run `vub browser fill --placeholder "Search networks..." --value "11155111"`, `vub browser count --role button --name Select --exact` (prints `1`), `vub browser click --role button --name Select --exact`. The row shows `Loading…`, then step 2 appears: `vub browser wait --role textbox --name "Contract Address" --timeout 120000`. The header shows `evm Sepolia`.
- **Load a verified contract.** Run `vub browser fill --role textbox --name "Contract Address" --value 0x753E2CFc06cF3bD485B846238828a9DA543BFF41` and `vub browser wait --text "Contract loaded" --timeout 90000`. The alert reads `Contract Contract_0X753E loaded successfully with 16 functions`, the page shows `Source: Fetched` with a `repo.sourcify.dev` link, and `Next` is enabled. Capture `vub browser snapshot --out wizard/02-contract.aria.txt`.
- **Pick a function.** Run `vub browser click --role button --name Next --exact`, `vub browser wait --text "Writable Functions"`, `vub browser fill --placeholder "Filter functions..." --value "Input String"`, then `vub browser click --role button --name Select --exact` (one match). Step 4 opens on the `General` tab: `vub browser wait --role tab --name General`.
- **Customize a field.** Fields first (see Gotchas: a field edit after a title edit reverts the title). Run `vub browser click --role tab --name Fields` and `vub browser fill --role textbox --name "Field Label" --value "Message"`. Snapshot the tab: `vub browser snapshot --role tabpanel --out wizard/04-fields.aria.txt`.
- **Customize the title.** Run `vub browser click --role tab --name General`, `vub browser fill --role textbox --name "Form Title" --value "VUB Proof Form"`, then wait until it is applied: `vub browser wait --role heading --name "VUB Proof Form" --timeout 10000` (the sidebar's saved Contract UI heading updates). Only then leave the tab.
- **Execution method.** Run `vub browser click --role tab --name "Execution Method"`. The `EOA (External Account)` method is selected with `radio "Allow any EOA to execute" [checked]`; `OpenZeppelin Relayer` and `Safe Multisig` are listed.
- **Preview.** `vub browser click --role button --name "Preview Form"` shows heading `VUB Proof Form` and textbox `Message *`; `Back to Editor` returns.
- **Complete.** Run `vub browser click --role button --name Next --exact`, `vub browser wait --role heading --name Complete` and `vub browser wait --role heading --name "VUB Proof Form" --within main`. The preview shows heading `VUB Proof Form`, textbox `Message *`, `Execution: eoa` and a disabled `Execute Transaction` (no wallet connected). Capture `vub browser snapshot --out wizard/05-complete.aria.txt` and `vub browser screenshot --out wizard/05-complete.png`.

## Gotchas

- **The page can reload itself once on the first network selection of a fresh dependency cache.** Vite discovers a new dependency when the EVM runtime loads (`logs/vite.log`: `new dependencies optimized: ... optimized dependencies changed. reloading`), reloads the page and the wizard is back on step 1 with nothing selected. Check that log line, then repeat the network step; later runs reuse the cache in `apps/builder/node_modules/.vite`.
- **Form title edits are debounced (500 ms) and dropped if the `General` tab unmounts first.** Switching tabs, `Preview Form` or `Next` right after typing loses the new title. Always wait for the sidebar heading to show the new title before leaving the tab. A fast user can hit this too; report it as a product issue, not a harness flake.
- **A field edit reverts an earlier form-title edit (product bug on `main` 90841c045).** Change the title on `General`, see it applied in the sidebar, then edit `Field Label` on `Fields`: the sidebar retypes the title back to the default (`Input String Form`) and the Complete preview and exported app use the default. Edit fields before the title, and always assert the title on `Complete`. Report this bug; do not route around it silently.
- The sidebar title animates with a typewriter effect, so a snapshot taken mid-animation shows a partial heading such as `Input String F|`. Wait for the full name before asserting.
- Network rows have no per-network accessible name; their buttons are all named `Select`. Filter the list down to one row first (chain ID is unique).
- The `Contract Address` box loads on input; there is no submit button. Under load the RPC health probe can time out (`[ERROR][testEvmRpcConnection] Connection test failed: AbortError` in `logs/browser-console.log`) and show `RPC Provider Unavailable`/`Block Explorer Unavailable` alerts. If `Contract loaded` does not appear, clear and re-fill the address once; if it still fails, check `vub doctor` and report the outage instead of pasting an ABI to get past it (pasting is `wizard-contract-abi`, a different sub-feature).
- Without `apps/builder/.env` Etherscan keys the ABI comes from Sourcify; the reference contract is Sourcify-verified, so this does not block the journey.
- Execution needs a connected wallet; this harness has no wallet extension. `Execute Transaction` stays disabled; do not claim transaction execution as verified.
- Midnight shows in the ecosystem list as `button "Midnight"` without an icon name; Stellar and Polkadot load their own networks. Only EVM is mapped here.
