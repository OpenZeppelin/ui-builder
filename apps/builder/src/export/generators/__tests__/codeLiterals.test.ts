import { describe, expect, it } from 'vitest';

import {
  assertIdentifier,
  toCommentText,
  toPackageName,
  toSingleQuotedStringContent,
} from '../codeLiterals';

const LINE_SEPARATOR = String.fromCharCode(0x2028);
const PARAGRAPH_SEPARATOR = String.fromCharCode(0x2029);

describe('toSingleQuotedStringContent', () => {
  it.each([
    'plain',
    `it's "quoted"`,
    'back\\slash \\',
    'trailing backslash\\',
    'new\nline\r\ttab',
    `separators ${LINE_SEPARATOR} ${PARAGRAPH_SEPARATOR}`,
    "braces {x} and $& $` $' $$",
    '*/ and /* and </script>',
    'unicode 送金 🚀',
  ])('round-trips %j through a single-quoted literal', (value) => {
    const literal = `'${toSingleQuotedStringContent(value)}'`;

    expect(new Function(`return ${literal};`)()).toBe(value);
    expect(literal).not.toMatch(/[\r\n]/);
    expect(literal).not.toContain(LINE_SEPARATOR);
    expect(literal).not.toContain(PARAGRAPH_SEPARATOR);
  });
});

describe('toCommentText', () => {
  it('cannot end a block comment', () => {
    expect(toCommentText('a */ b **/ c')).not.toContain('*/');
  });

  it('keeps the text on one line', () => {
    expect(toCommentText(`a\nb\r\nc${LINE_SEPARATOR}d`)).toBe('a b c d');
  });

  it('leaves ordinary text alone', () => {
    expect(toCommentText('transfer_address_uint256')).toBe('transfer_address_uint256');
  });
});

describe('assertIdentifier', () => {
  it('returns valid identifiers', () => {
    expect(assertIdentifier('EvmAdapter', 'Adapter')).toBe('EvmAdapter');
    expect(assertIdentifier('$sepolia_1', 'Network')).toBe('$sepolia_1');
  });

  it.each(['', '1abc', 'a b', 'a-b', 'a;b', "a'"])('rejects %j', (value) => {
    expect(() => assertIdentifier(value, 'Thing')).toThrow('Thing must be a valid identifier');
  });
});

describe('toPackageName', () => {
  it('keeps names that are already valid', () => {
    expect(toPackageName('transfer_address_uint256-form', 'fallback')).toBe(
      'transfer_address_uint256-form'
    );
  });

  it('lowercases and replaces characters npm does not allow', () => {
    expect(toPackageName(`Transfer "x" {y} */-form`, 'fallback')).toBe('transfer-x-y-form');
  });

  it('falls back when nothing usable is left', () => {
    expect(toPackageName('送金', 'exported-form')).toBe('exported-form');
  });
});
