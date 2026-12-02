/**
 * Pure text operations behind the TemplateProcessor.
 *
 * Inserted values (form schemas, contract schemas, labels, function ids) can contain any
 * text, including `$&`-style replacement patterns and strings that look like template
 * placeholders. To keep them as data, all structural edits run on the template before any
 * value is inserted, and values are inserted in one pass with a function replacer, so
 * inserted text is never scanned again.
 */

/** Values inserted by the common post-processing step. */
export interface PostProcessingOptions {
  networkConfigImportName?: string;
  adapterClassName?: string;
  adapterPackageName?: string;
  formConfigJSON?: string;
  contractSchemaJSON?: string;
  executionConfigJSON?: string;
}

/** Exact template text mapped to what replaces it. */
export type LiteralReplacements = Map<string, string>;

const PARAM_PLACEHOLDER = /@@([a-zA-Z0-9-]+)@@/g;

const TEMPLATE_COMMENT_LINES =
  /^[ \t]*\/\*------------TEMPLATE COMMENT START------------\*\/[\s\S]*?\/\*------------TEMPLATE COMMENT END------------\*\/\r?\n/gm;
const TEMPLATE_COMMENT_INLINE =
  /\/\*------------TEMPLATE COMMENT START------------\*\/[\s\S]*?\/\*------------TEMPLATE COMMENT END------------\*\//g;
const TS_EXPECT_ERROR_LINE = /\/\/\s*@ts-expect-error.*\n/g;
// Left behind by comment-style import placeholders in older templates.
const MALFORMED_PLACEHOLDER_IMPORT = /import\s*\{\s*\{\/\*\*\/\}\s*\}\s*from/g;

/**
 * Removes content that only exists for template authors: template comment blocks
 * and `@ts-expect-error` lines.
 */
export function removeTemplateOnlyContent(template: string): string {
  return template
    .replace(TEMPLATE_COMMENT_LINES, '')
    .replace(TEMPLATE_COMMENT_INLINE, '')
    .replace(TS_EXPECT_ERROR_LINE, '');
}

/**
 * Repairs imports produced by comment-style placeholders, e.g. `import { {/**\/} } from`.
 * Runs on the template before values are inserted.
 */
export function repairPlaceholderImports(template: string, importName: string | undefined): string {
  if (!importName) return template;
  return template.replace(MALFORMED_PLACEHOLDER_IMPORT, () => `import { ${importName} } from`);
}

/**
 * Builds the replacements for every `@@param-name@@` placeholder in the template.
 * Names are kebab-case in templates and camelCase in params; objects are inserted as
 * JSON and missing values as an empty string.
 */
export function getParamReplacements(
  template: string,
  params: Record<string, unknown>
): LiteralReplacements {
  const replacements: LiteralReplacements = new Map();
  for (const [placeholder, paramName] of template.matchAll(PARAM_PLACEHOLDER)) {
    replacements.set(placeholder, formatParamValue(params[toCamelCase(paramName)]));
  }
  return replacements;
}

/**
 * Builds the replacements for the class and import name placeholders and the
 * JSON insertion markers.
 */
export function getPostProcessingReplacements(options: PostProcessingOptions): LiteralReplacements {
  const replacements: LiteralReplacements = new Map();
  if (options.networkConfigImportName) {
    replacements.set('NetworkConfigPlaceholder', options.networkConfigImportName);
  }
  if (options.adapterClassName) {
    replacements.set('AdapterPlaceholder', options.adapterClassName);
  }
  if (options.formConfigJSON) {
    replacements.set('return {}; /*@@FORM_SCHEMA_JSON@@*/', `return ${options.formConfigJSON};`);
  }
  if (options.contractSchemaJSON) {
    replacements.set(
      'return {}; /*@@CONTRACT_SCHEMA_JSON@@*/',
      `return ${options.contractSchemaJSON};`
    );
  }
  if (options.executionConfigJSON) {
    replacements.set(
      'return undefined; /*@@EXECUTION_CONFIG_JSON@@*/',
      `return ${options.executionConfigJSON};`
    );
  }
  return replacements;
}

/**
 * Replaces every occurrence of each key with its value in a single left-to-right pass.
 * Longer keys win when several start at the same position. Values are inserted as-is
 * (no `$` pattern expansion) and are never scanned for further keys.
 */
export function replaceLiterals(text: string, replacements: LiteralReplacements): string {
  if (replacements.size === 0) return text;
  const alternatives = [...replacements.keys()]
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp);
  const pattern = new RegExp(alternatives.join('|'), 'g');
  return text.replace(pattern, (match) => replacements.get(match) ?? match);
}

/**
 * Replaces the first match of `marker` with `value`, inserting the value verbatim
 * (no `$` pattern expansion).
 */
export function replaceMarker(text: string, marker: RegExp, value: string): string {
  return text.replace(marker, () => value);
}

function formatParamValue(value: unknown): string {
  if (typeof value === 'object' && value !== null) {
    return JSON.stringify(value);
  }
  return String(value ?? '');
}

function toCamelCase(kebabName: string): string {
  return kebabName.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
