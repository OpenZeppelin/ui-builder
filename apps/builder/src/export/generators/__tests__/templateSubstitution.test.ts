import { describe, expect, it } from 'vitest';

import {
  getParamReplacements,
  getPostProcessingReplacements,
  removeTemplateOnlyContent,
  replaceLiterals,
  replaceMarker,
} from '../templateSubstitution';

const REPLACEMENT_PATTERNS = ['$&', "$'", '$`', '$$', '$1', '$<name>'];

describe('replaceLiterals', () => {
  it.each(REPLACEMENT_PATTERNS)('inserts a value containing %s verbatim', (pattern) => {
    const value = `before ${pattern} after`;

    expect(replaceLiterals('x = @@v@@;', new Map([['@@v@@', value]]))).toBe(`x = ${value};`);
  });

  it('never re-scans inserted text for other placeholders', () => {
    const replacements = new Map([
      ['@@a@@', 'contains @@b@@ and AdapterPlaceholder'],
      ['@@b@@', 'B'],
      ['AdapterPlaceholder', 'EvmAdapter'],
    ]);

    expect(replaceLiterals('@@a@@ | @@b@@ | AdapterPlaceholder', replacements)).toBe(
      'contains @@b@@ and AdapterPlaceholder | B | EvmAdapter'
    );
  });

  it('prefers the longest placeholder starting at the same position', () => {
    const replacements = new Map([
      ['@@function-id@@', 'short'],
      ['@@function-id-comment-text@@', 'long'],
    ]);

    expect(replaceLiterals('@@function-id-comment-text@@ @@function-id@@', replacements)).toBe(
      'long short'
    );
  });

  it('treats regular expression characters in placeholders literally', () => {
    const replacements = new Map([['return {}; /*@@X@@*/', 'return 1;']]);

    expect(replaceLiterals('return {}; /*@@X@@*/ return {}; /*@@X@@*/', replacements)).toBe(
      'return 1; return 1;'
    );
  });

  it('returns the text unchanged when there is nothing to replace', () => {
    expect(replaceLiterals('text', new Map())).toBe('text');
  });
});

describe('getParamReplacements', () => {
  it('maps kebab-case placeholders to camelCase params', () => {
    const replacements = getParamReplacements('@@adapter-class-name@@ @@chain-id@@ @@missing@@', {
      adapterClassName: 'EvmAdapter',
      chainId: 1,
    });

    expect(Object.fromEntries(replacements)).toEqual({
      '@@adapter-class-name@@': 'EvmAdapter',
      '@@chain-id@@': '1',
      '@@missing@@': '',
    });
  });

  it('stringifies object params as JSON', () => {
    const replacements = getParamReplacements('@@config@@', { config: { a: "$'" } });

    expect(replacements.get('@@config@@')).toBe(`{"a":"$'"}`);
  });
});

describe('getPostProcessingReplacements', () => {
  it('only includes the values that are provided', () => {
    const replacements = getPostProcessingReplacements({
      adapterClassName: 'EvmAdapter',
      formConfigJSON: '{"title":"$&"}',
    });

    expect(Object.fromEntries(replacements)).toEqual({
      AdapterPlaceholder: 'EvmAdapter',
      'return {}; /*@@FORM_SCHEMA_JSON@@*/': 'return {"title":"$&"};',
    });
  });
});

describe('removeTemplateOnlyContent', () => {
  it('removes template comment blocks and ts-expect-error lines', () => {
    const template = [
      '/*------------TEMPLATE COMMENT START------------*/',
      '// for template authors',
      '/*------------TEMPLATE COMMENT END------------*/',
      '// @ts-expect-error - placeholder',
      "import x from 'x';",
    ].join('\n');

    expect(removeTemplateOnlyContent(template)).toBe("import x from 'x';");
  });
});

describe('replaceMarker', () => {
  it.each(REPLACEMENT_PATTERNS)('inserts code containing %s verbatim', (pattern) => {
    const code = `load('${pattern}');`;

    expect(replaceMarker('a /*@@M@@*/ b', /\/\*@@M@@\*\//, code)).toBe(`a ${code} b`);
  });
});
