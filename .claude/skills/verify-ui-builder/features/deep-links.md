# Deep links

Opening the builder with query parameters selects the ecosystem and network and loads the contract without any clicks, landing on `Load Contract` with `Contract loaded`. The builder clears the query string right after reading it so later navigation does not reload the contract. Parameters and aliases are documented in `apps/builder/docs/deeplinks.md`.

## Sub-features

- `deeplink-full` loads ecosystem + network + contract (`?ecosystem=evm&networkId=ethereum-sepolia&address=0x...`).
- `deeplink-chainid` resolves the network from `chainId` when `networkId` is absent.
- `deeplink-aliases` accepts `contractAddress`/`identifier` for `address` and `networkid` for `networkId`.
- `deeplink-service` forces the ABI provider with `service=sourcify|etherscan`.
- `deeplink-ecosystem-only` preselects an ecosystem and stays on step 1.
- `deeplink-url-cleared` removes the query string after it is consumed.

## How to get to it (user POV)

- Follow a link from docs, a block explorer or a message: `<builder-url>/?ecosystem=...`.

## Driving it with vub

Preconditions:

- `vub doctor` is OK and reports the browser reaches the internet.

- **Full link.** Run `vub browser click --role button --name "New Contract UI"`, then `vub browser open "/?ecosystem=evm&networkId=ethereum-sepolia&address=0x753E2CFc06cF3bD485B846238828a9DA543BFF41" --timeout 120000` and `vub browser wait --text "Contract loaded" --timeout 120000`. Step 2 shows `evm Sepolia`, the address in `Contract Address *` and `button "View Contract State (0x753E...FF41)"`.
- **URL cleared.** Run `vub browser url`. It prints the app root without a query string.
- **chainId variant.** Repeat with `"/?ecosystem=evm&chainId=11155111&address=0x753E2CFc06cF3bD485B846238828a9DA543BFF41"`; the same Sepolia state results.
- **Forced service.** Append `&service=sourcify`; the loaded state shows `Source: Fetched` with a `repo.sourcify.dev` link. `service=etherscan` needs an Etherscan key in `apps/builder/.env`; without one, expect the builder to report the provider failure and fall back.
- **Ecosystem only.** Open `"/?ecosystem=evm"`; step 1 stays with `Ethereum (EVM)` selected and the network list shown.
- **Proof.** Capture `vub browser snapshot --out deep-links/full.aria.txt` and `vub browser screenshot --out deep-links/full.png` after `Contract loaded`.

## Gotchas

- Deep links are read on the first load of the page. `open` performs a full navigation, so each link is a fresh load; clicking inside the app after that does not re-read parameters (the URL is already cleared).
- Start from `New Contract UI` so a loaded saved entry does not mask the deep-link state.
- Only `deeplink-full` and `deeplink-url-cleared` were driven in the skill's proof run; the other variants follow `apps/builder/docs/deeplinks.md` and still need a first live proof.
