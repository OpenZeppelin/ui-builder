/**
 * Helpers that turn values into text that is safe to place in generated source code.
 *
 * Values such as function ids, titles and labels come from contract definitions and
 * imported configurations, so generated code must only ever contain them as data:
 * inside string literals or comments, escaped for that position.
 */

const LINE_BREAKS = /[\r\n\u2028\u2029]+/g;
const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const PACKAGE_NAME_UNSAFE = /[^a-z0-9._-]+/g;
const MAX_PACKAGE_NAME_LENGTH = 214;

/**
 * Escapes a value for use between the quotes of a single-quoted JS/TS string literal.
 *
 * @example `const title = '${toSingleQuotedStringContent(value)}';`
 */
export function toSingleQuotedStringContent(value: string): string {
  // JSON escapes backslashes, double quotes and control characters; single quotes
  // and the two JS line separators are left, so escape those as well.
  return JSON.stringify(value)
    .slice(1, -1)
    .replace(/'/g, "\\'")
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/**
 * Makes a value safe to show inside a block comment on a single line:
 * the comment terminator is broken up and line breaks become spaces.
 */
export function toCommentText(value: string): string {
  return value.replace(/\*\//g, '* /').replace(LINE_BREAKS, ' ');
}

/**
 * Ensures a value used as a code identifier (class or import name) is a plain identifier.
 *
 * @throws Error naming the value when it is not.
 */
export function assertIdentifier(value: string, description: string): string {
  if (!IDENTIFIER.test(value)) {
    throw new Error(`${description} must be a valid identifier, got: ${JSON.stringify(value)}`);
  }
  return value;
}

/**
 * Derives a valid npm package name from free text (e.g. a function id).
 *
 * @param value The source text.
 * @param fallback Used when nothing usable is left after cleaning.
 */
export function toPackageName(value: string, fallback: string): string {
  const name = value
    .toLowerCase()
    .replace(PACKAGE_NAME_UNSAFE, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[-._]+|[-._]+$/g, '')
    .slice(0, MAX_PACKAGE_NAME_LENGTH);
  return name || fallback;
}
