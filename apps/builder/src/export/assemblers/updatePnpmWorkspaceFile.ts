import { logger } from '@openzeppelin/ui-utils';

import {
  getUiPackageOverrides,
  renderExportedPnpmWorkspaceYaml,
} from '../constants/pnpmOnlyBuiltDependencies';

/**
 * Writes the exported app's pnpm-workspace.yaml: `allowBuilds`, plus `overrides` that pin every
 * `@openzeppelin/ui-*` package to the range package.json depends on directly. Run it after
 * package.json has its final dependencies (see `updatePackageJsonFile`).
 *
 * @param projectFiles - The current map of project files to be modified.
 */
export function updatePnpmWorkspaceFile(
  projectFiles: Record<string, string | Uint8Array | Blob>
): void {
  const packageJson = projectFiles['package.json'];
  if (typeof packageJson !== 'string') {
    throw new Error('package.json is missing; cannot write pnpm-workspace.yaml');
  }
  const overrides = getUiPackageOverrides(JSON.parse(packageJson));
  projectFiles['pnpm-workspace.yaml'] = renderExportedPnpmWorkspaceYaml(overrides);
  logger.info(
    'File Assembly (updatePnpmWorkspaceFile)',
    `pnpm-workspace.yaml written with ${Object.keys(overrides).length} ui-* override(s).`
  );
}
