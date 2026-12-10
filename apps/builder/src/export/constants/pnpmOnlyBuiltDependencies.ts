/**
 * Packages allowed to run install/build scripts under pnpm 11+ (dependency sandbox).
 * Keep in sync with `allowBuilds` keys in the repo root `pnpm-workspace.yaml`.
 *
 * Note: pnpm 11 ignores `package.json` → `pnpm.onlyBuiltDependencies` for standalone
 * projects; exports must ship a `pnpm-workspace.yaml` with `packages: ['.']` and this
 * `allowBuilds` map (see `renderExportedPnpmWorkspaceYaml`).
 */
export const PNPM_WORKSPACE_ALLOW_BUILD_PACKAGES: readonly string[] = [
  '@openzeppelin/adapter-stellar',
  '@swc/core',
  'bigint-buffer',
  'blake-hash',
  'bufferutil',
  'classic-level',
  'esbuild',
  'keccak',
  'protobufjs',
  'secp256k1',
  'tiny-secp256k1',
  'unrs-resolver',
  'usb',
  'utf-8-validate',
];

/** Scope prefix of the UIKit packages (published from the openzeppelin-ui repo). */
export const UI_PACKAGE_PREFIX = '@openzeppelin/ui-';

function yamlAllowBuildKey(packageName: string): string {
  return packageName.includes('/') ? `'${packageName}'` : packageName;
}

function yamlQuote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/**
 * pnpm overrides that make every `@openzeppelin/ui-*` package resolve to the range the exported
 * app depends on directly, so only one copy of each is installed.
 *
 * pnpm's release-age gate (`minimumReleaseAge`, on by default in pnpm 11) applies to transitive
 * ranges but lets a direct dependency through when only a newer release can meet it. With a
 * UIKit release younger than the gate, the app's own `^3.14.1` then installs 3.14.1 while
 * ui-react's and ui-renderer's `^3.14.0` resolve to 3.14.0: two copies split React context
 * and the app fails on load. Overriding the transitive ranges with the direct one avoids that
 * without touching the gate. Adapter packages only declare ui-* as peers, so they use the
 * app's copy and need no override.
 *
 * @param packageJson The exported app's final package.json
 * @returns Package name → version range, taken from `dependencies` / `devDependencies`
 */
export function getUiPackageOverrides(packageJson: {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}): Record<string, string> {
  const overrides: Record<string, string> = {};
  for (const deps of [packageJson.devDependencies, packageJson.dependencies]) {
    for (const [name, range] of Object.entries(deps ?? {})) {
      if (name.startsWith(UI_PACKAGE_PREFIX)) {
        overrides[name] = range;
      }
    }
  }
  return overrides;
}

/**
 * Minimal workspace so pnpm 11 applies `allowBuilds` (not supported via package.json alone),
 * plus the `overrides` given (see `getUiPackageOverrides`).
 */
export function renderExportedPnpmWorkspaceYaml(overrides: Record<string, string> = {}): string {
  const lines = [
    '# pnpm 11+ — allow dependency install/postinstall scripts (mirrors ui-builder monorepo).',
    'packages:',
    "  - '.'",
    'allowBuilds:',
    ...[...PNPM_WORKSPACE_ALLOW_BUILD_PACKAGES]
      .sort()
      .map((p) => `  ${yamlAllowBuildKey(p)}: true`),
  ];
  const overrideNames = Object.keys(overrides).sort();
  if (overrideNames.length > 0) {
    lines.push(
      '# One copy of each @openzeppelin/ui-* package: transitive ranges follow the direct ones.',
      'overrides:',
      ...overrideNames.map((name) => `  ${yamlQuote(name)}: ${yamlQuote(overrides[name])}`)
    );
  }
  return `${lines.join('\n')}\n`;
}
