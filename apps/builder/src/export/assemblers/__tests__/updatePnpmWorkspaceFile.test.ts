import { describe, expect, it } from 'vitest';

import {
  getUiPackageOverrides,
  PNPM_WORKSPACE_ALLOW_BUILD_PACKAGES,
  renderExportedPnpmWorkspaceYaml,
} from '../../constants/pnpmOnlyBuiltDependencies';
import { updatePnpmWorkspaceFile } from '../updatePnpmWorkspaceFile';

describe('getUiPackageOverrides', () => {
  it('takes every @openzeppelin/ui-* dependency with its exact range', () => {
    expect(
      getUiPackageOverrides({
        dependencies: {
          '@openzeppelin/ui-components': '^3.14.1',
          '@openzeppelin/ui-react': '^3.3.2',
          '@openzeppelin/adapter-evm': '^6.1.1',
          react: '^19.2.1',
        },
        devDependencies: { '@openzeppelin/ui-styles': '^1.2.1', vite: '^7.3.2' },
      })
    ).toEqual({
      '@openzeppelin/ui-components': '^3.14.1',
      '@openzeppelin/ui-react': '^3.3.2',
      '@openzeppelin/ui-styles': '^1.2.1',
    });
  });

  it('leaves adapter packages out: they only peer on ui-*', () => {
    const overrides = getUiPackageOverrides({
      dependencies: { '@openzeppelin/adapter-stellar': '^6.0.2' },
    });
    expect(overrides).toEqual({});
  });

  it('keeps non-registry ranges as they are (local file: exports)', () => {
    expect(
      getUiPackageOverrides({
        dependencies: { '@openzeppelin/ui-types': 'file:../openzeppelin-ui/packages/types' },
      })
    ).toEqual({ '@openzeppelin/ui-types': 'file:../openzeppelin-ui/packages/types' });
  });

  it('prefers the dependencies range when a package is in both lists', () => {
    expect(
      getUiPackageOverrides({
        dependencies: { '@openzeppelin/ui-utils': '^4.0.3' },
        devDependencies: { '@openzeppelin/ui-utils': '^4.0.1' },
      })
    ).toEqual({ '@openzeppelin/ui-utils': '^4.0.3' });
  });

  it('handles a package.json without dependency lists', () => {
    expect(getUiPackageOverrides({})).toEqual({});
  });
});

describe('renderExportedPnpmWorkspaceYaml', () => {
  it('writes no overrides section when there are none', () => {
    const yaml = renderExportedPnpmWorkspaceYaml();
    expect(yaml).not.toContain('overrides:');
    expect(yaml).toContain("packages:\n  - '.'\n");
    for (const pkg of PNPM_WORKSPACE_ALLOW_BUILD_PACKAGES) {
      expect(yaml).toContain(pkg.includes('/') ? `  '${pkg}': true` : `  ${pkg}: true`);
    }
    expect(yaml).not.toMatch(/minimumReleaseAge/);
  });

  it('writes sorted, quoted overrides after allowBuilds', () => {
    const yaml = renderExportedPnpmWorkspaceYaml({
      '@openzeppelin/ui-react': '^3.3.2',
      '@openzeppelin/ui-components': '^3.14.1',
    });
    const [beforeOverrides, overridesBlock] = yaml.split('overrides:\n');
    expect(beforeOverrides).toContain('allowBuilds:');
    expect(overridesBlock).toBe(
      "  '@openzeppelin/ui-components': '^3.14.1'\n  '@openzeppelin/ui-react': '^3.3.2'\n"
    );
    expect(yaml).not.toMatch(/minimumReleaseAge/);
  });

  it('escapes single quotes in values', () => {
    expect(renderExportedPnpmWorkspaceYaml({ '@openzeppelin/ui-types': "file:../it's" })).toContain(
      "  '@openzeppelin/ui-types': 'file:../it''s'\n"
    );
  });
});

describe('updatePnpmWorkspaceFile', () => {
  it('renders pnpm-workspace.yaml from the final package.json', () => {
    const projectFiles: Record<string, string | Uint8Array | Blob> = {
      'package.json': JSON.stringify({
        dependencies: {
          '@openzeppelin/ui-components': '^3.14.1',
          '@openzeppelin/adapter-evm': '^6.1.1',
        },
      }),
    };
    updatePnpmWorkspaceFile(projectFiles);
    expect(projectFiles['pnpm-workspace.yaml']).toBe(
      renderExportedPnpmWorkspaceYaml({ '@openzeppelin/ui-components': '^3.14.1' })
    );
  });

  it('replaces an earlier pnpm-workspace.yaml', () => {
    const projectFiles: Record<string, string | Uint8Array | Blob> = {
      'package.json': JSON.stringify({ dependencies: { '@openzeppelin/ui-utils': '^4.0.3' } }),
      'pnpm-workspace.yaml': 'stale',
    };
    updatePnpmWorkspaceFile(projectFiles);
    expect(projectFiles['pnpm-workspace.yaml']).toContain("'@openzeppelin/ui-utils': '^4.0.3'");
  });

  it('fails when package.json is missing', () => {
    expect(() => updatePnpmWorkspaceFile({})).toThrow(/package\.json is missing/);
  });
});
