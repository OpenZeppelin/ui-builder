/**
 * TemplateProcessor class responsible for processing code templates
 * with various placeholder formats and applying post-processing steps.
 */
import type { Options, Plugin } from 'prettier';
import * as babelPlugin from 'prettier/plugins/babel';
import * as estreePlugin from 'prettier/plugins/estree';
import * as typescriptPlugin from 'prettier/plugins/typescript';
import * as prettierStandalone from 'prettier/standalone';

import { logger } from '@openzeppelin/ui-utils';

import {
  getParamReplacements,
  getPostProcessingReplacements,
  removeTemplateOnlyContent,
  repairPlaceholderImports,
  replaceLiterals,
  type PostProcessingOptions,
} from './templateSubstitution';

export class TemplateProcessor {
  private templates: Record<string, string> | null = null;
  private initializing: Promise<void> | null = null;

  constructor(
    private templateFiles: Record<string, string> | Record<string, () => Promise<string>>
  ) {}

  /**
   * Ensure templates are loaded
   */
  private async ensureTemplatesLoaded(): Promise<void> {
    // If already loaded, return immediately
    if (this.templates !== null) {
      return Promise.resolve();
    }

    // If already initializing, wait for that to complete
    if (this.initializing !== null) {
      return this.initializing;
    }

    // Start loading
    this.initializing = this.loadTemplates();
    await this.initializing;

    // Clear initializing promise
    this.initializing = null;
  }

  /**
   * Load templates from the provided template files
   */
  private async loadTemplates(): Promise<void> {
    // Map of template name to content
    const templates: Record<string, string> = {};

    // Process all discovered template files
    for (const path in this.templateFiles) {
      // Extract the template name from the path (e.g., "../codeTemplates/form-component.template.tsx" -> "form-component")
      const match = path.match(/\/codeTemplates\/([^.]+)\.template\.tsx$/);
      if (match) {
        const templateName = match[1];
        // Check if it's a function (lazy loaded) or string (eager loaded)
        const fileContent = this.templateFiles[path];
        if (typeof fileContent === 'function') {
          // Load the template content asynchronously (lazy loaded)
          templates[templateName] = await fileContent();
        } else {
          // Use the content directly (eager loaded)
          templates[templateName] = fileContent;
        }
      }
    }

    // If no templates were found, log a warning
    if (Object.keys(templates).length === 0) {
      logger.warn('TemplateProcessor', 'No template files found in the codeTemplates directory');
    } else {
      logger.info(
        'TemplateProcessor',
        `Loaded ${Object.keys(templates).length} templates: ${Object.keys(templates).join(', ')}`
      );
    }

    this.templates = templates;
  }

  /**
   * Process a template by replacing placeholders with actual values.
   *
   * Template-only content (template comment blocks, `@ts-expect-error` lines) is removed
   * first. Then every `@@param-name@@` placeholder and, when `postProcessing` is given,
   * every post-processing placeholder (see `applyCommonPostProcessing`) is replaced in a
   * single pass, so inserted values are never re-interpreted.
   *
   * @param templateName The name of the template to process
   * @param params The parameters to inject into the template
   * @param postProcessing Values for the class/import placeholders and JSON markers
   * @returns The processed template
   */
  public async processTemplate<T extends Record<string, unknown>>(
    templateName: string,
    params: T,
    postProcessing?: PostProcessingOptions
  ): Promise<string> {
    await this.ensureTemplatesLoaded();

    const template = this.templates![templateName];

    if (!template) {
      throw new Error(
        `Template "${templateName}" not found. Please ensure the template file exists.`
      );
    }

    const structure = this.prepareStructure(template, postProcessing);
    const replacements = getParamReplacements(structure, params);
    if (postProcessing) {
      for (const [placeholder, value] of getPostProcessingReplacements(postProcessing)) {
        replacements.set(placeholder, value);
      }
    }
    return replaceLiterals(structure, replacements);
  }

  /**
   * Apply common post-processing steps to template output: removes template-only
   * content and replaces `NetworkConfigPlaceholder`, `AdapterPlaceholder` and the JSON
   * insertion markers in a single pass.
   *
   * Generators should pass these options to `processTemplate` instead, so that all
   * values are inserted in the same pass.
   *
   * @param processedTemplate The template text
   * @param options Values for the placeholders and markers
   * @returns The post-processed template
   */
  public async applyCommonPostProcessing(
    processedTemplate: string,
    options?: PostProcessingOptions
  ): Promise<string> {
    const structure = this.prepareStructure(processedTemplate, options);
    return replaceLiterals(structure, getPostProcessingReplacements(options ?? {}));
  }

  /** Structural edits that must happen before any value is inserted. */
  private prepareStructure(template: string, options?: PostProcessingOptions): string {
    let structure = removeTemplateOnlyContent(template);
    structure = repairPlaceholderImports(structure, options?.networkConfigImportName);
    return repairPlaceholderImports(structure, options?.adapterClassName);
  }

  /**
   * Format the final code using Prettier
   *
   * @param code The code to format
   * @param parser The parser to use (defaults to 'typescript')
   * @returns The formatted code
   */
  public async formatFinalCode(code: string, parser: string = 'typescript'): Promise<string> {
    try {
      // Configure Prettier for TypeScript formatting
      const prettierConfig: Options = {
        parser,
        semi: true,
        singleQuote: true,
        tabWidth: 2,
        printWidth: 100,
        trailingComma: 'es5',
        arrowParens: 'always',
        bracketSpacing: true,
        quoteProps: 'as-needed', // Ensures object keys aren't quoted unless necessary
      };

      // Add plugins to the configuration
      const config: Options & { plugins: Plugin[] } = {
        ...prettierConfig,
        plugins: [estreePlugin.default, typescriptPlugin.default, babelPlugin.default],
      };

      // Format the entire code file
      return await prettierStandalone.format(code, config);
    } catch (error) {
      logger.warn(
        'TemplateProcessor',
        `Error formatting code with Prettier: ${String(error)}. Returning unformatted code.`
      );
      // Return the original unformatted code as a fallback
      return code;
    }
  }

  /**
   * Format JSON using Prettier
   *
   * @param jsonString The JSON string to format
   * @returns The formatted JSON string
   */
  public async formatJson(jsonString: string): Promise<string> {
    try {
      // Use the 'json-stringify' parser, which relies on the estree plugin
      return await this.formatCodeWithPrettier(jsonString, 'json-stringify', {
        printWidth: 80,
      });
    } catch (error) {
      logger.warn(
        'TemplateProcessor',
        `Error formatting JSON: ${String(error)}. Returning unformatted JSON.`
      );
      return jsonString;
    }
  }

  /**
   * Internal Prettier formatting function
   */
  private async formatCodeWithPrettier(
    code: string,
    parser: string,
    options?: Options
  ): Promise<string> {
    const defaultOptions: Options = {
      parser: parser,
      // Ensure estree plugin is included (it handles json-stringify)
      plugins: [typescriptPlugin.default, estreePlugin.default, babelPlugin.default],
      // You can add more Prettier options here if needed
    };

    return prettierStandalone.format(code, { ...defaultOptions, ...options });
  }
}
