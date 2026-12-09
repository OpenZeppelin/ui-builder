import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
type ExecImpl = (cmd: string, opts: object) => string;

const core = require('../lib/update-export-versions-core.cjs') as {
  ADAPTER_PACKAGES: string[];
  NoReleaseInMajorError: new (...args: unknown[]) => Error;
  resolveAdapterVersion: (
    packageName: string,
    options?: { localAdaptersPath?: string; execSyncImpl?: ExecImpl; major?: number }
  ) => string | null;
  getNpmVersion: (packageName: string, execImpl?: ExecImpl) => string | null;
  getNpmVersionInMajor: (packageName: string, major: number, execImpl?: ExecImpl) => string | null;
  getRangeMajor: (range: string) => number | null;
  getBuilderMajor: (
    packageName: string,
    builderPackageJson: {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    }
  ) => number;
  getAdapterVersionFromLocalPath: (packageName: string, localAdaptersRoot: string) => string | null;
};

/** Fake `npm view <pkg> dist-tags.latest versions --json` answer */
const npmMeta = (latest: string, versions: string[] | string): ExecImpl =>
  vi.fn().mockReturnValue(JSON.stringify({ 'dist-tags.latest': latest, versions }));

describe('update-export-versions published adapter metadata', () => {
  it('lists only @openzeppelin/adapter-* public packages (no legacy ui-builder names)', () => {
    for (const name of core.ADAPTER_PACKAGES) {
      expect(name).toMatch(/^@openzeppelin\/adapter-/);
      expect(name).not.toContain('ui-builder');
    }
    expect(core.ADAPTER_PACKAGES).toContain('@openzeppelin/adapter-evm');
    expect(core.ADAPTER_PACKAGES).toHaveLength(5);
  });

  it('resolves adapter versions from npm when no local override path is provided', () => {
    const exec = vi.fn().mockReturnValue('1.4.2\n');
    const v = core.resolveAdapterVersion('@openzeppelin/adapter-evm', {
      localAdaptersPath: '',
      execSyncImpl: exec as (cmd: string, opts: object) => string,
    });
    expect(v).toBe('1.4.2');
    expect(exec).toHaveBeenCalledWith(
      'npm view @openzeppelin/adapter-evm version',
      expect.objectContaining({ encoding: 'utf8' })
    );
  });

  it('prefers LOCAL_ADAPTERS_PATH package.json over npm', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oz-adapters-'));
    try {
      const pkgDir = path.join(dir, 'packages', 'adapter-evm');
      fs.mkdirSync(pkgDir, { recursive: true });
      fs.writeFileSync(path.join(pkgDir, 'package.json'), JSON.stringify({ version: '9.8.7' }));

      const exec = vi.fn();
      const v = core.resolveAdapterVersion('@openzeppelin/adapter-evm', {
        localAdaptersPath: dir,
        execSyncImpl: exec as (cmd: string, opts: object) => string,
      });

      expect(v).toBe('9.8.7');
      expect(exec).not.toHaveBeenCalled();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('falls back to npm when LOCAL_ADAPTERS_PATH is set but package.json is missing', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oz-adapters-empty-'));
    try {
      const exec = vi.fn().mockReturnValue('3.0.0\n');
      const v = core.resolveAdapterVersion('@openzeppelin/adapter-stellar', {
        localAdaptersPath: dir,
        execSyncImpl: exec as (cmd: string, opts: object) => string,
      });
      expect(v).toBe('3.0.0');
      expect(exec).toHaveBeenCalled();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('getAdapterVersionFromLocalPath returns null for unknown package folder', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oz-adapters-partial-'));
    try {
      const v = core.getAdapterVersionFromLocalPath('@openzeppelin/adapter-evm', dir);
      expect(v).toBeNull();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('update-export-versions stays on the builder major', () => {
  it('reads the major of the usual range forms', () => {
    expect(core.getRangeMajor('^6.0.2')).toBe(6);
    expect(core.getRangeMajor('~6.1.0')).toBe(6);
    expect(core.getRangeMajor('6.0.2')).toBe(6);
    expect(core.getRangeMajor('6.x')).toBe(6);
    expect(core.getRangeMajor('^7.0.0-rc.1')).toBe(7);
    expect(core.getRangeMajor('^0.4.1')).toBe(0);
  });

  it('returns null for ranges without a single major', () => {
    expect(core.getRangeMajor('workspace:*')).toBeNull();
    expect(core.getRangeMajor('*')).toBeNull();
    expect(core.getRangeMajor('>=6.0.0 <8.0.0')).toBeNull();
    expect(core.getRangeMajor('^6.0.0 || ^7.0.0')).toBeNull();
  });

  it('takes the major from the builder dependencies or devDependencies', () => {
    const builder = {
      dependencies: { '@openzeppelin/adapter-stellar': '^6.0.2' },
      devDependencies: { '@openzeppelin/ui-styles': '^1.1.1' },
    };
    expect(core.getBuilderMajor('@openzeppelin/adapter-stellar', builder)).toBe(6);
    expect(core.getBuilderMajor('@openzeppelin/ui-styles', builder)).toBe(1);
  });

  it('fails clearly when the builder does not depend on the package or has no single major', () => {
    expect(() => core.getBuilderMajor('@openzeppelin/adapter-evm', { dependencies: {} })).toThrow(
      /not a dependency of apps\/builder\/package\.json/
    );
    expect(() =>
      core.getBuilderMajor('@openzeppelin/adapter-evm', {
        dependencies: { '@openzeppelin/adapter-evm': 'workspace:*' },
      })
    ).toThrow(/Cannot read one major from the range "workspace:\*"/);
  });

  it('uses the latest dist-tag when it is in the builder major', () => {
    const exec = npmMeta('6.1.1', ['6.0.0', '6.1.0', '6.1.1']);
    expect(core.getNpmVersionInMajor('@openzeppelin/adapter-evm', 6, exec)).toBe('6.1.1');
    expect(exec).toHaveBeenCalledWith(
      'npm view @openzeppelin/adapter-evm dist-tags.latest versions --json',
      expect.objectContaining({ encoding: 'utf8' })
    );
  });

  it('keeps the builder major when a newer major is latest', () => {
    const exec = npmMeta('7.0.0', ['6.0.1', '6.0.2', '7.0.0-rc.0', '7.0.0']);
    expect(core.getNpmVersionInMajor('@openzeppelin/adapter-stellar', 6, exec)).toBe('6.0.2');
  });

  it('takes a later release in the builder major, compared numerically, and skips prereleases', () => {
    const exec = npmMeta('7.0.0', ['6.0.9', '6.0.10', '6.1.0-rc.0', '7.0.0']);
    expect(core.getNpmVersionInMajor('@openzeppelin/adapter-stellar', 6, exec)).toBe('6.0.10');
  });

  it('accepts a single version reported as a string', () => {
    const exec = npmMeta('1.0.0', '1.0.0');
    expect(core.getNpmVersionInMajor('@openzeppelin/ui-styles', 1, exec)).toBe('1.0.0');
  });

  it('throws NoReleaseInMajorError when the builder major has no stable release', () => {
    const exec = npmMeta('7.0.0', ['7.0.0-rc.0', '7.0.0', '8.0.0-rc.0']);
    let error: unknown;
    try {
      core.getNpmVersionInMajor('@openzeppelin/adapter-stellar', 8, exec);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(core.NoReleaseInMajorError);
    expect((error as Error).message).toMatch(
      /No stable 8\.x release of @openzeppelin\/adapter-stellar on npm \(latest is 7\.0\.0\)/
    );
  });

  it('returns null when npm cannot be queried', () => {
    const exec = vi.fn().mockImplementation(() => {
      throw new Error('network down');
    });
    expect(core.getNpmVersionInMajor('@openzeppelin/adapter-evm', 6, exec)).toBeNull();
  });

  it('resolveAdapterVersion follows the given major on npm', () => {
    const exec = npmMeta('7.0.0', ['6.0.2', '7.0.0']);
    const v = core.resolveAdapterVersion('@openzeppelin/adapter-stellar', {
      localAdaptersPath: '',
      execSyncImpl: exec,
      major: 6,
    });
    expect(v).toBe('6.0.2');
  });

  it('resolveAdapterVersion still prefers LOCAL_ADAPTERS_PATH when a major is given', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oz-adapters-major-'));
    try {
      const pkgDir = path.join(dir, 'packages', 'adapter-stellar');
      fs.mkdirSync(pkgDir, { recursive: true });
      fs.writeFileSync(path.join(pkgDir, 'package.json'), JSON.stringify({ version: '7.1.0' }));
      const exec = vi.fn();
      const v = core.resolveAdapterVersion('@openzeppelin/adapter-stellar', {
        localAdaptersPath: dir,
        execSyncImpl: exec,
        major: 6,
      });
      expect(v).toBe('7.1.0');
      expect(exec).not.toHaveBeenCalled();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
