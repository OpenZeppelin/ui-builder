'use strict';

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

/** Public adapter packages whose stable versions sync into apps/builder/src/export/versions.ts */
const ADAPTER_PACKAGES = [
  '@openzeppelin/adapter-evm',
  '@openzeppelin/adapter-midnight',
  '@openzeppelin/adapter-polkadot',
  '@openzeppelin/adapter-solana',
  '@openzeppelin/adapter-stellar',
];

/**
 * @param {string} packageName
 * @param {(cmd: string, opts: import('child_process').ExecSyncOptions) => string} execImpl
 * @returns {string | null}
 */
function getNpmVersion(packageName, execImpl = execSync) {
  try {
    const version = execImpl(`npm view ${packageName} version`, {
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    }).trim();
    return version || null;
  } catch {
    return null;
  }
}

const STABLE_VERSION = /^(\d+)\.(\d+)\.(\d+)$/;

/** Thrown when npm has no stable release in the major the builder depends on. */
class NoReleaseInMajorError extends Error {
  /**
   * @param {string} packageName
   * @param {number} major
   * @param {string | null} latest
   */
  constructor(packageName, major, latest) {
    super(
      `No stable ${major}.x release of ${packageName} on npm (latest is ${latest ?? 'unknown'}). ` +
        `Exports stay on the major apps/builder/package.json depends on: move the builder's ` +
        `dependency to a published major first.`
    );
    this.name = 'NoReleaseInMajorError';
  }
}

/**
 * Major version of a dependency range such as ^6.0.2, ~6.1.0, 6.0.2 or 6.x.
 * @param {string} range
 * @returns {number | null} null when the range has no single major (workspace:*, *, >=6 <8, ...)
 */
function getRangeMajor(range) {
  const match = /^[\^~]?v?(\d+)(?:\.(?:\d+|x|\*)){0,2}(?:-[0-9A-Za-z.-]+)?$/.exec(
    String(range).trim()
  );
  return match ? Number(match[1]) : null;
}

/**
 * Major of the range apps/builder/package.json declares for a package. Exported apps follow that
 * major, so a new major on npm does not reach exports before the builder itself moves to it.
 * @param {string} packageName
 * @param {{ dependencies?: Record<string, string>; devDependencies?: Record<string, string> }} builderPackageJson
 * @returns {number}
 */
function getBuilderMajor(packageName, builderPackageJson) {
  const range =
    builderPackageJson.dependencies?.[packageName] ??
    builderPackageJson.devDependencies?.[packageName];
  if (range === undefined) {
    throw new Error(`${packageName} is not a dependency of apps/builder/package.json.`);
  }
  const major = getRangeMajor(range);
  if (major === null) {
    throw new Error(
      `Cannot read one major from the range "${range}" of ${packageName} in apps/builder/package.json.`
    );
  }
  return major;
}

/**
 * @param {string} a stable x.y.z
 * @param {string} b stable x.y.z
 */
function compareStableVersions(a, b) {
  const pa = STABLE_VERSION.exec(a).slice(1).map(Number);
  const pb = STABLE_VERSION.exec(b).slice(1).map(Number);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

/**
 * Newest stable npm release of a package within one major: the `latest` dist-tag when it is in
 * that major (the same answer as `npm view <pkg> version`), else the highest stable x.y.z of it.
 *
 * @param {string} packageName
 * @param {number} major
 * @param {(cmd: string, opts: import('child_process').ExecSyncOptions) => string} execImpl
 * @returns {string | null} null when npm cannot be queried
 * @throws {NoReleaseInMajorError} when npm answers but has no stable release in that major
 */
function getNpmVersionInMajor(packageName, major, execImpl = execSync) {
  let meta;
  try {
    meta = JSON.parse(
      execImpl(`npm view ${packageName} dist-tags.latest versions --json`, {
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'pipe'],
      })
    );
  } catch {
    return null;
  }
  const latest = typeof meta?.['dist-tags.latest'] === 'string' ? meta['dist-tags.latest'] : null;
  const inMajor = (v) =>
    typeof v === 'string' && STABLE_VERSION.test(v) && Number(v.split('.')[0]) === major;
  if (latest && inMajor(latest)) {
    return latest;
  }
  const candidates = []
    .concat(meta?.versions ?? [])
    .filter(inMajor)
    .sort(compareStableVersions);
  if (candidates.length === 0) {
    throw new NoReleaseInMajorError(packageName, major, latest);
  }
  return candidates[candidates.length - 1];
}

/**
 * @param {string} packageName e.g. @openzeppelin/adapter-evm
 * @param {string} localAdaptersRoot absolute or cwd-relative path to openzeppelin-adapters checkout
 * @returns {string | null}
 */
function getAdapterVersionFromLocalPath(packageName, localAdaptersRoot) {
  try {
    const nameWithoutScope = packageName.split('/')[1];
    if (!nameWithoutScope) return null;
    const packageJsonPath = path.resolve(
      localAdaptersRoot,
      'packages',
      nameWithoutScope,
      'package.json'
    );
    if (!fs.existsSync(packageJsonPath)) {
      return null;
    }
    const raw = fs.readFileSync(packageJsonPath, 'utf8');
    const pkg = JSON.parse(raw);
    return typeof pkg.version === 'string' ? pkg.version : null;
  } catch {
    return null;
  }
}

/**
 * Resolve the stable version string used in versions.ts for an adapter package.
 * Prefers LOCAL_ADAPTERS_PATH (or options.localAdaptersPath) when set and resolvable; otherwise npm
 * registry: the newest release within options.major when given, else the `latest` dist-tag.
 *
 * @param {string} packageName
 * @param {{ localAdaptersPath?: string; execSyncImpl?: typeof execSync; major?: number }} [options]
 * @returns {string | null}
 * @throws {NoReleaseInMajorError} when options.major is given and npm has no stable release in it
 */
function resolveAdapterVersion(packageName, options = {}) {
  const fromEnv = process.env.LOCAL_ADAPTERS_PATH;
  const localRoot = options.localAdaptersPath ?? fromEnv;
  if (localRoot) {
    const resolvedRoot = path.resolve(localRoot);
    const localVersion = getAdapterVersionFromLocalPath(packageName, resolvedRoot);
    if (localVersion) {
      return localVersion;
    }
  }
  const execImpl = options.execSyncImpl ?? execSync;
  if (typeof options.major === 'number') {
    return getNpmVersionInMajor(packageName, options.major, execImpl);
  }
  return getNpmVersion(packageName, execImpl);
}

module.exports = {
  ADAPTER_PACKAGES,
  NoReleaseInMajorError,
  resolveAdapterVersion,
  getNpmVersion,
  getNpmVersionInMajor,
  getRangeMajor,
  getBuilderMajor,
  getAdapterVersionFromLocalPath,
};
