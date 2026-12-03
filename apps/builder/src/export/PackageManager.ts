/**
 * PackageManager
 *
 * This class is responsible for managing dependencies in exported form projects.
 * It loads configuration from adapters and renderer to determine which
 * dependencies to include in the package.json of exported projects.
 */
/**
 * VIRTUAL MODULE IMPORT
 *
 * This import uses a virtual module provided by the 'renderer-config-provider'
 * Vite plugin defined in vite.config.ts.
 *
 * WHY THIS APPROACH:
 * Previous implementation used import.meta.glob to dynamically discover
 * this configuration file across package boundaries:
 *
 * ```
 * const rendererConfigFile = import.meta.glob('../../renderer/src/config.ts', {
 *   eager: true,
 * }) as GlobImportResult;
 * ```
 *
 * However, in development mode (pnpm dev), import.meta.glob cannot reliably
 * resolve paths that cross package boundaries in a monorepo, causing the error:
 * "Export failed: No renderer configuration file found"
 *
 * The virtual module approach works consistently in both development and production
 * environments while preserving all the build-time optimization benefits.
 *
 * TEST CONFIGURATION:
 * For tests, there's a matching plugin in vitest.config.ts that provides a minimal mock
 * implementation of this module. Most tests provide their own mock via the constructor
 * parameters, but the virtual module is necessary to satisfy this import statement.
 */
import { rendererConfig } from 'virtual:renderer-config';

import type { RendererConfig } from '@openzeppelin/ui-renderer';
import { Ecosystem, UiKitConfiguration } from '@openzeppelin/ui-types';
import { logger } from '@openzeppelin/ui-utils';

import { toPackageName } from './generators/codeLiterals';

import { adapterPackageMap } from '../core/ecosystemManager';
import type { ExportOptions } from '../core/types/ExportTypes';
import type { BuilderFormConfig } from '../core/types/FormTypes';
import { AdapterConfigLoader } from './AdapterConfigLoader';
import { applyDependencyFloor } from './dependencyFloors';
import { packageVersions } from './versions';

/**
 * PackageManager is responsible for managing dependencies in exported form projects.
 * It dynamically loads configuration files from adapters and the renderer
 * package to determine the dependencies required for different chain types and
 * field types.
 */
export class PackageManager {
  private rendererConfig: RendererConfig;
  private adapterConfigLoader: AdapterConfigLoader;

  /**
   * Creates a new PackageManager instance
   * @param mockRendererConfig Optional renderer config for testing
   * @param mockAdapterConfigLoader Optional adapter config loader for testing
   */
  constructor(mockRendererConfig?: RendererConfig, mockAdapterConfigLoader?: AdapterConfigLoader) {
    this.rendererConfig = mockRendererConfig || this.loadRendererConfig();
    this.adapterConfigLoader = mockAdapterConfigLoader || new AdapterConfigLoader();
  }

  /**
   * Load renderer configuration
   *
   * This method loads the renderer configuration that defines
   * which dependencies are needed for different field types.
   *
   * NOTE: This implementation uses the rendererConfig imported
   * from the virtual module rather than trying to discover it via
   * import.meta.glob, which doesn't work reliably across package
   * boundaries in development mode.
   *
   * @returns The renderer configuration
   */
  private loadRendererConfig(): RendererConfig {
    // Use the imported config from the virtual module
    if (!rendererConfig) {
      throw new Error('No renderer configuration file found');
    }

    // Validate the config object has required properties
    if (!this.isRendererConfig(rendererConfig)) {
      throw new Error(
        'Invalid renderer configuration. ' +
          'The export "rendererConfig" is missing required properties'
      );
    }

    return rendererConfig;
  }

  /**
   * Check if an object appears to be a RendererConfig
   * @param obj The object to check
   * @returns True if the object has the required RendererConfig properties
   */
  private isRendererConfig(obj: unknown): obj is RendererConfig {
    if (!obj || typeof obj !== 'object') return false;

    // Check for properties required in RendererConfig
    const candidate = obj as Partial<RendererConfig>;
    return (
      candidate.fieldDependencies !== undefined &&
      candidate.coreDependencies !== undefined &&
      typeof candidate.fieldDependencies === 'object' &&
      typeof candidate.coreDependencies === 'object'
    );
  }

  /**
   * Get core dependencies from renderer config
   * @returns Record of package names to version ranges
   */
  private getCoreDependencies(): Record<string, string> {
    return this.rendererConfig.coreDependencies;
  }

  /**
   * Get chain-specific runtime dependencies from adapter config
   * @param ecosystem The ecosystem
   * @returns Record of package names to version ranges
   */
  private async getChainDependencies(ecosystem: Ecosystem): Promise<Record<string, string>> {
    const adapterConfig = await this.adapterConfigLoader.loadConfig(ecosystem);
    if (!adapterConfig) {
      return {};
    }
    return adapterConfig.dependencies.runtime;
  }

  /**
   * Get chain-specific development dependencies from adapter config
   * Includes both dev dependencies (type definitions) and build dependencies (Vite plugins).
   *
   * @param ecosystem The ecosystem
   * @returns Record of package names to version ranges
   */
  private async getChainDevDependencies(ecosystem: Ecosystem): Promise<Record<string, string>> {
    const adapterConfig = await this.adapterConfigLoader.loadConfig(ecosystem);
    const devDeps: Record<string, string> = {};

    // Add adapter-defined dev dependencies (e.g., @types packages)
    if (adapterConfig?.dependencies.dev) {
      Object.assign(devDeps, adapterConfig.dependencies.dev);
    }

    // Add adapter-defined build dependencies (e.g., Vite plugins)
    if (adapterConfig?.dependencies.build) {
      Object.assign(devDeps, adapterConfig.dependencies.build);
    }

    return devDeps;
  }

  /**
   * Get field-specific runtime dependencies from renderer config
   * @param formConfig The form configuration
   * @returns Record of package names to version ranges
   */
  private getFieldDependencies(formConfig: BuilderFormConfig): Record<string, string> {
    const dependencies: Record<string, string> = {};

    // Get unique field types used in the form
    const fieldTypes = new Set(formConfig.fields.map((field) => field.type));

    // Add dependencies for each field type
    for (const fieldType of fieldTypes) {
      const fieldDeps = this.rendererConfig.fieldDependencies[fieldType];

      if (fieldDeps) {
        // Extract runtime dependencies
        Object.assign(dependencies, fieldDeps.runtimeDependencies);
      }
    }

    return dependencies;
  }

  /**
   * Get field-specific development dependencies from renderer config
   * @param formConfig The form configuration
   * @returns Record of package names to version ranges
   */
  private getFieldDevDependencies(formConfig: BuilderFormConfig): Record<string, string> {
    const devDependencies: Record<string, string> = {};

    // Check if fields exist
    if (!formConfig.fields || !Array.isArray(formConfig.fields)) {
      return devDependencies;
    }

    // Get unique field types used in the form
    const fieldTypes = new Set(formConfig.fields.map((field) => field.type));

    // Add dev dependencies for each field type
    for (const fieldType of fieldTypes) {
      const fieldDeps = this.rendererConfig.fieldDependencies[fieldType];

      if (fieldDeps && fieldDeps.devDependencies) {
        // Merge dev dependencies
        Object.assign(devDependencies, fieldDeps.devDependencies);
      }
    }

    return devDependencies;
  }

  /**
   * Get the combined dependencies needed for a form
   *
   * @param formConfig Form configuration from the builder
   * @param ecosystem The ecosystem
   * @returns Record of dependency packages and versions
   */
  async getDependencies(
    formConfig: BuilderFormConfig,
    ecosystem: Ecosystem
  ): Promise<Record<string, string>> {
    const adapterPackageName = adapterPackageMap[ecosystem];

    // Get adapter-specific runtime dependencies
    const ecosystemDependencies = await this.getChainDependencies(ecosystem);

    // Get UI kit specific dependencies
    const uiKitDependencies = await this.getUiKitDependencies(ecosystem, formConfig.uiKitConfig);

    const combined = {
      ...this.getCoreDependencies(),
      ...this.getFieldDependencies(formConfig),
      ...ecosystemDependencies, // Include adapter's runtime dependencies
      ...uiKitDependencies,
    };

    // Add the adapter package itself if available
    if (adapterPackageName) {
      combined[adapterPackageName] = 'workspace:*'; // Use workspace protocol for now
      combined['@openzeppelin/ui-types'] = 'workspace:*';
      combined['@openzeppelin/ui-components'] = 'workspace:*';
      combined['@openzeppelin/ui-utils'] = 'workspace:*';
      combined['@openzeppelin/ui-renderer'] = 'workspace:*';
      combined['@openzeppelin/ui-react'] = 'workspace:*';
    }

    // Wallet stacks (wagmi / WalletConnect): eventemitter3 is aliased + pre-bundled in
    // generated vite.config.ts. Transitive wallet deps (eventemitter3, debug, …) are
    // hoisted via export .npmrc public-hoist-pattern (role-manager uses shamefullyHoist).

    return combined;
  }

  /**
   * Get UI kit-specific runtime dependencies from adapter config
   * @param ecosystem The ecosystem
   * @param uiKitConfig The UI kit configuration
   * @returns Record of package names to version ranges
   */
  private async getUiKitDependencies(
    ecosystem: Ecosystem,
    uiKitConfig?: UiKitConfiguration
  ): Promise<Record<string, string>> {
    if (!uiKitConfig?.kitName) {
      return {};
    }
    const adapterConfig = await this.adapterConfigLoader.loadConfig(ecosystem);
    const kitName = uiKitConfig.kitName;
    if (!adapterConfig || !adapterConfig.uiKits || !adapterConfig.uiKits[kitName]) {
      return {};
    }
    return adapterConfig.uiKits[kitName].dependencies.runtime;
  }

  /**
   * Get the combined dev dependencies needed for the project
   *
   * @param formConfig The form configuration
   * @param ecosystem The ecosystem
   * @returns Record of development dependency packages and versions
   */
  async getDevDependencies(
    formConfig: BuilderFormConfig,
    ecosystem: Ecosystem
  ): Promise<Record<string, string>> {
    // Get chain-specific dev dependencies
    const ecosystemDevDependencies = await this.getChainDevDependencies(ecosystem);

    // Get field-specific dev dependencies
    const fieldDevDependencies = this.getFieldDevDependencies(formConfig);

    return {
      ...ecosystemDevDependencies,
      ...fieldDevDependencies,
    };
  }

  /**
   * Get the combined overrides needed for a form
   *
   * @param formConfig The form configuration
   * @param ecosystem The ecosystem
   * @returns Record of dependency packages and versions
   */
  private async getOverrides(
    formConfig: BuilderFormConfig,
    ecosystem: Ecosystem
  ): Promise<Record<string, string>> {
    const adapterConfig = await this.adapterConfigLoader.loadConfig(ecosystem);
    if (!adapterConfig) {
      return {};
    }

    const adapterOverrides = adapterConfig.overrides || {};

    const uiKitConfig = formConfig.uiKitConfig;
    const kitName = uiKitConfig?.kitName;
    const uiKitOverrides = (kitName && adapterConfig.uiKits?.[kitName]?.overrides) || {};

    return {
      ...adapterOverrides,
      ...uiKitOverrides,
    };
  }

  /**
   * Get patched dependencies from the adapter config.
   * Returns a mapping of package@version to patch file path for pnpm.patchedDependencies.
   *
   * @param ecosystem The ecosystem
   * @returns Record of patched package identifiers to patch file paths
   */
  async getPatchedDependencies(ecosystem: Ecosystem): Promise<Record<string, string>> {
    const adapterConfig = await this.adapterConfigLoader.loadConfig(ecosystem);
    if (!adapterConfig?.patchedDependencies) {
      return {};
    }

    // Transform the patch file names to include the patches/ directory prefix
    const patchedDeps: Record<string, string> = {};
    for (const [packageId, patchFileName] of Object.entries(adapterConfig.patchedDependencies)) {
      patchedDeps[packageId] = `patches/${patchFileName}`;
    }
    return patchedDeps;
  }

  /**
   * Updates the package.json content with correct dependencies, metadata, and scripts.
   *
   * @param originalContent Original package.json content string
   * @param formConfig The form configuration
   * @param ecosystem The ecosystem
   * @param functionId The function ID
   * @param options Export options, including the environment (`env`)
   * @returns Updated package.json content string
   */
  async updatePackageJson(
    originalContent: string,
    formConfig: BuilderFormConfig,
    ecosystem: Ecosystem,
    functionId: string,
    options: Partial<ExportOptions> = {} // Includes 'env' field
  ): Promise<string> {
    try {
      const packageJson = JSON.parse(originalContent);

      // Ensure dependencies and devDependencies objects exist
      packageJson.dependencies = packageJson.dependencies || {};
      packageJson.devDependencies = packageJson.devDependencies || {};

      // Get all dependencies and configuration
      const dependencies = await this.getDependencies(formConfig, ecosystem);
      const devDependencies = await this.getDevDependencies(formConfig, ecosystem);
      const overrides = await this.getOverrides(formConfig, ecosystem);
      const patchedDependencies = await this.getPatchedDependencies(ecosystem);

      // Merge dependencies
      const finalDependencies = {
        ...packageJson.dependencies,
        ...dependencies,
        ...(options.dependencies || {}),
      };

      // Apply versioning strategy based on environment
      packageJson.dependencies = this.applyVersioningStrategy(
        finalDependencies,
        options.env // Pass env here
      );

      // Merge dev dependencies
      const originalDevDependencies = { ...(packageJson.devDependencies || {}) }; // Store original safely

      // Apply versioning to the new dev dependencies
      const versionedDevDependencies = this.applyVersioningStrategy(devDependencies, options.env);

      // Merge original dev deps with the processed new ones
      packageJson.devDependencies = {
        ...originalDevDependencies,
        ...versionedDevDependencies,
      };

      // Remove devDependencies key if the final merged object is empty
      if (Object.keys(packageJson.devDependencies).length === 0) {
        delete packageJson.devDependencies;
      }

      // Set package name and description. The name is derived from free text (the
      // function id comes from the contract definition), so reduce it to a valid npm name.
      packageJson.name = toPackageName(
        options.projectName || `${functionId}-form`,
        'exported-form'
      );

      // Use custom description if provided, otherwise use the default format
      packageJson.description = options.description || `Transaction form for ${functionId}`;

      // Add author and license if provided
      if (options.author) {
        packageJson.author = options.author;
      }

      if (options.license) {
        packageJson.license = options.license;
      }

      // Add overrides if any exist
      if (Object.keys(overrides).length > 0) {
        packageJson.overrides = overrides;
      }

      // Add pnpm.patchedDependencies if any patches are required
      // This enables adapters (like Midnight) to specify patches for browser compatibility
      if (Object.keys(patchedDependencies).length > 0) {
        packageJson.pnpm = {
          ...(packageJson.pnpm || {}),
          patchedDependencies,
        };
      }

      // Add upgrade instructions if workspace dependencies are present
      this.addUpgradeInstructions(packageJson);

      // Format and return updated package.json content
      return JSON.stringify(packageJson, null, 2);
    } catch (error) {
      // Log error and re-throw to ensure failure is surfaced
      logger.error('PackageManager', 'Error updating package.json:', error); // Use logger
      throw new Error(`Error updating package.json: ${(error as Error).message}`);
    }
  }

  /**
   * Applies the versioning strategy based on the environment.
   *
   * For @openzeppelin/ui-* packages (openzeppelin-ui repo):
   * - 'local': Uses file: protocol pointing to local openzeppelin-ui checkout
   * - 'staging'/'production': Uses stable published versions (^x.y.z) - no RC pipeline
   *
   * For @openzeppelin/adapter-* packages (published from openzeppelin-adapters):
   * - 'local': Uses workspace:* for monorepo development
   * - 'staging'/'production': Uses the release recorded in versions.ts (^x.y.z); staging keeps
   *   an RC version recorded there as-is (see `publishedAdapterVersion`)
   *
   * @param dependencies Original dependencies object
   * @param env The target environment ('local' | 'staging' | 'production')
   * @returns Dependencies object with versions adjusted based on strategy
   */
  private applyVersioningStrategy(
    dependencies: Record<string, string>,
    env: 'local' | 'staging' | 'production' | undefined = 'production' // Default to 'production'
  ): Record<string, string> {
    const updatedDependencies: Record<string, string> = {};

    // Adapter packages (published npm; versions.ts synced via scripts/update-export-versions.cjs)
    const adapterPackages = new Set(Object.values(adapterPackageMap));

    // UI packages (openzeppelin-ui repo)
    const uiPackages = new Set([
      '@openzeppelin/ui-types',
      '@openzeppelin/ui-utils',
      '@openzeppelin/ui-styles',
      '@openzeppelin/ui-components',
      '@openzeppelin/ui-renderer',
      '@openzeppelin/ui-react',
      '@openzeppelin/ui-storage',
    ]);

    // Map UI package names to their directory in openzeppelin-ui
    const uiPackageDirectories: Record<string, string> = {
      '@openzeppelin/ui-types': 'packages/types',
      '@openzeppelin/ui-utils': 'packages/utils',
      '@openzeppelin/ui-styles': 'packages/styles',
      '@openzeppelin/ui-components': 'packages/components',
      '@openzeppelin/ui-renderer': 'packages/renderer',
      '@openzeppelin/ui-react': 'packages/react',
      '@openzeppelin/ui-storage': 'packages/storage',
    };

    // Get the local UI path from environment or use default sibling directory
    const localUiPath = process.env.LOCAL_UI_PATH || '../openzeppelin-ui';

    for (const [pkgName, version] of Object.entries(dependencies)) {
      // Handle UI packages (from openzeppelin-ui repo)
      // These use standard semver - no RC flow, staging uses stable versions
      if (uiPackages.has(pkgName)) {
        if (env === 'local') {
          // Local development: Use file: protocol pointing to openzeppelin-ui
          const pkgDir = uiPackageDirectories[pkgName];
          updatedDependencies[pkgName] = `file:${localUiPath}/${pkgDir}`;
        } else {
          // Staging + Production: Use stable published versions (no RC pipeline in openzeppelin-ui)
          const managedVersion =
            packageVersions[pkgName as keyof typeof packageVersions] || version;
          if (managedVersion.startsWith('^')) {
            updatedDependencies[pkgName] = managedVersion;
          } else {
            updatedDependencies[pkgName] = `^${managedVersion}`;
          }
        }
      }
      // Handle adapter packages (ui-builder repo)
      else if (adapterPackages.has(pkgName)) {
        const managedVersion = packageVersions[pkgName as keyof typeof packageVersions] || version;

        // Local development uses the workspace packages (current monorepo code).
        updatedDependencies[pkgName] =
          env === 'local'
            ? 'workspace:*'
            : this.publishedAdapterVersion(pkgName, managedVersion, env);
      } else {
        // External packages: use as-is, but elevate known floors (e.g. viem for ENS).
        updatedDependencies[pkgName] = applyDependencyFloor(pkgName, version);
      }
    }
    return updatedDependencies;
  }

  /**
   * Version of a published adapter package for a staging or production export.
   *
   * Both pin the release recorded in versions.ts (`^x.y.z`), so a staging export never
   * ships an older adapter than a production one. Staging keeps an RC version recorded
   * in versions.ts (e.g. `2.0.0-rc.1`) as-is, so an RC can still be tried in staging.
   * Dist-tags such as `rc` are not used: they can trail the latest release.
   *
   * @param pkgName Adapter package name, for the warning below
   * @param managedVersion Version from versions.ts, or the template's own when it has none
   * @param env The target environment
   * @returns The version range to write into the exported package.json
   */
  private publishedAdapterVersion(
    pkgName: string,
    managedVersion: string,
    env: 'staging' | 'production'
  ): string {
    if (env === 'staging' && managedVersion.includes('-rc')) {
      return managedVersion;
    }
    if (managedVersion === 'workspace:*') {
      logger.warn(
        'PackageManager',
        `Adapter package "${pkgName}" has no managed version in versions.ts. ` +
          `Falling back to 'latest' dist-tag for ${env}.`
      );
      return 'latest';
    }
    return managedVersion.startsWith('^') ? managedVersion : `^${managedVersion}`;
  }

  /**
   * Add upgrade instructions to package.json
   * @param packageJson Package.json object
   */
  private addUpgradeInstructions(packageJson: Record<string, unknown>): void {
    // Add a comment about how to update dependencies
    packageJson.scripts = packageJson.scripts || {};

    // Add a script to update the renderer package
    (packageJson.scripts as Record<string, string>)['update-renderer'] =
      'npm update @openzeppelin/ui-renderer';

    // Add a script to check for outdated dependencies
    (packageJson.scripts as Record<string, string>)['check-deps'] = 'npm outdated';
  }
}
