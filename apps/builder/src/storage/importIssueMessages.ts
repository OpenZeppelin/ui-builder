import { z } from 'zod';

/**
 * Wording of the problems an import reports.
 *
 * Import errors are shown to the user as-is. Their wording predates zod 4, which phrases
 * most problems differently, so `importErrorMap` writes them the way earlier versions of
 * the builder did. A message a schema sets itself (e.g. `refine(check, 'Invalid date')`)
 * still takes precedence over this map.
 */

/** Error map for `safeParse` on the import schemas. */
export const importErrorMap: z.core.$ZodErrorMap = (issue) => {
  switch (issue.code) {
    case 'invalid_type':
      return issue.input === undefined
        ? 'Required'
        : `Expected ${expectedTypeName(issue.expected)}, received ${typeNameOf(issue.input)}`;
    case 'invalid_value':
      return describeInvalidValue(issue.values, issue.input);
    case 'invalid_format':
      return issue.format === 'regex' ? 'Invalid' : undefined;
    case 'too_big':
      return describeSize(issue.origin, 'at most', issue.maximum);
    case 'too_small':
      return describeSize(issue.origin, 'at least', issue.minimum);
    case 'invalid_union':
      return issue.discriminator
        ? `Invalid discriminator value. Expected ${quoteList(Array.isArray(issue.options) ? issue.options : [])}`
        : undefined;
    default:
      return undefined;
  }
};

const MAX_PATH_LENGTH = 120;

/**
 * Describes a problem as "path: message".
 *
 * When a value matched none of the alternatives it may take (e.g. a nested setting that
 * can be any JSON value), the problem reported is the one from the alternative of the
 * value's own type, such as "too many items" for a list, rather than "Invalid input".
 */
export function describeIssue(issue: z.core.$ZodIssue | undefined): string {
  if (!issue) return 'unknown problem';
  const { path, message } = innermostIssue(issue, []);
  if (!path.length) return message;

  const fullPath = path.map(String).join('.');
  if (fullPath.length <= MAX_PATH_LENGTH) return `${fullPath}: ${message}`;

  const half = MAX_PATH_LENGTH / 2;
  return `${fullPath.slice(0, half - 1)}…${fullPath.slice(-half)}: ${message}`;
}

function innermostIssue(
  issue: z.core.$ZodIssue,
  parentPath: PropertyKey[]
): { path: PropertyKey[]; message: string } {
  const path = [...parentPath, ...issue.path];
  if (issue.code === 'invalid_union' && !issue.discriminator) {
    const matchingType = issue.errors.find(
      ([first]) =>
        first !== undefined && !(first.code === 'invalid_type' && first.path.length === 0)
    );
    if (matchingType) return innermostIssue(matchingType[0], path);
  }
  return { path, message: issue.message };
}

function describeInvalidValue(values: readonly unknown[], input: unknown): string {
  if (input === undefined) return 'Required';
  const expected = quoteList(values);
  return typeof input === 'string'
    ? `Invalid enum value. Expected ${expected}, received '${input}'`
    : `Expected ${expected}, received ${typeNameOf(input)}`;
}

function describeSize(
  origin: string,
  bound: 'at most' | 'at least',
  limit: number | bigint
): string | undefined {
  if (origin === 'string') return `String must contain ${bound} ${limit} character(s)`;
  if (origin === 'array') return `Array must contain ${bound} ${limit} element(s)`;
  return undefined;
}

function expectedTypeName(expected: string): string {
  return expected === 'record' ? 'object' : expected;
}

/** Type name of a parsed JSON value. */
function typeNameOf(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

function quoteList(values: readonly unknown[]): string {
  return values.map((value) => `'${String(value)}'`).join(' | ');
}
