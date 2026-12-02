import { beforeAll, describe, expect, it } from 'vitest';

import type { EvmNetworkConfig } from '@openzeppelin/ui-types';

import { createMinimalContractSchema, createMinimalFormConfig } from '../../utils/testConfig';
import { AppCodeGenerator } from '../AppCodeGenerator';
import { toCommentText } from '../codeLiterals';
import { getCodeShape, getStringLiterals, getSyntaxErrors } from './generatedCode';

/**
 * Function ids come from contract definitions (including manually entered ABIs)
 * and imported configurations, so generated code must contain them only as data.
 */

const LINE_SEPARATOR = String.fromCharCode(0x2028);

const networkConfig: EvmNetworkConfig = {
  id: 'escaping-test-evm',
  name: 'Escaping Test EVM',
  exportConstName: 'escapingTestNetwork',
  ecosystem: 'evm',
  network: 'ethereum',
  type: 'testnet',
  isTestnet: true,
  chainId: 1337,
  rpcUrl: 'http://localhost:8545',
  nativeCurrency: { name: 'TETH', symbol: 'TETH', decimals: 18 },
  apiUrl: '',
};

const TRICKY_FUNCTION_IDS: Array<[string, string]> = [
  ['a block comment terminator', 'transfer*/ x /*'],
  ['braces', 'transfer{1 + 1}'],
  ['JSX-like markup', 'transfer</h1><b>bold</b>'],
  ['single and double quotes', `it's "quoted"`],
  ['backslashes', 'path\\to\\fn'],
  ['template literal syntax', 'fn`${value}`'],
  ['line breaks', `first\nsecond\r\nthird${LINE_SEPARATOR}fourth`],
  ['unicode', 'überweisen_送金_🚀'],
  ['replacement patterns', "a $& b $' c $` d $$ e $1"],
  [
    'placeholder-looking text',
    'x @@adapter-class-name@@ AdapterPlaceholder NetworkConfigPlaceholder return {}; /*@@CONTRACT_SCHEMA_JSON@@*/',
  ],
  ['a ts-expect-error comment', 'fn // @ts-expect-error rest of line'],
];

/** Text placed in every user-editable string of the form and contract schema. */
const TRICKY_TEXTS: Array<[string, string]> = [
  ['replacement patterns', "T $& | $' | $` | $$ | $1 end"],
  ['an insertion marker', 'H return undefined; /*@@EXECUTION_CONFIG_JSON@@*/ E'],
  ['the form schema marker', 'return {}; /*@@FORM_SCHEMA_JSON@@*/'],
  ['a template placeholder', '@@function-id-comment-text@@ and AdapterPlaceholder'],
  ['a block comment terminator and braces', '*/ {x} /* `${y}`'],
  ['quotes and backslashes', `it's "quoted" \\ \\n`],
  ['unicode and line breaks', `送金 🚀\nnext${LINE_SEPARATOR}line`],
];

describe('AppCodeGenerator escaping of contract-provided values', () => {
  const generator = new AppCodeGenerator();
  let baselineAppShape: string;
  let baselineFormShape: string;

  const generateForm = (functionId: string) =>
    generator.generateFormComponent(
      createMinimalFormConfig(functionId),
      createMinimalContractSchema(functionId, 'evm'),
      networkConfig,
      functionId
    );

  beforeAll(async () => {
    baselineAppShape = getCodeShape(await generator.generateAppComponent('evm', 'transfer'));
    baselineFormShape = getCodeShape(await generateForm('transfer'));
  });

  describe('App.tsx header', () => {
    it.each(TRICKY_FUNCTION_IDS)('renders a function id with %s as literal text', async (_, id) => {
      const code = await generator.generateAppComponent('evm', id);

      expect(getSyntaxErrors(code)).toEqual([]);
      expect(getStringLiterals(code)).toContain(id);
      expect(getCodeShape(code)).toBe(baselineAppShape);
    });
  });

  describe('GeneratedForm.tsx', () => {
    it.each(TRICKY_FUNCTION_IDS)(
      'keeps a function id with %s inside comments and data',
      async (_, id) => {
        const code = await generateForm(id);

        expect(getSyntaxErrors(code)).toEqual([]);
        expect(code).toContain(`Generated Transaction Form for ${toCommentText(id)}`);
        // The id is still present, unchanged, in the inserted form schema.
        expect(getStringLiterals(code)).toContain(id);
        expect(getCodeShape(code)).toBe(baselineFormShape);
      }
    );
  });

  describe('form and contract text', () => {
    it.each(TRICKY_TEXTS)('keeps %s as literal text in every field', async (_, text) => {
      const formConfig = createMinimalFormConfig('transfer');
      formConfig.title = `title ${text}`;
      formConfig.description = `description ${text}`;
      formConfig.fields[0].label = `label ${text}`;
      formConfig.fields[0].helperText = `helper ${text}`;
      formConfig.fields[0].placeholder = `placeholder ${text}`;
      const contractSchema = createMinimalContractSchema('transfer', 'evm');
      contractSchema.name = `contract ${text}`;

      const code = await generator.generateFormComponent(
        formConfig,
        contractSchema,
        networkConfig,
        'transfer'
      );

      expect(getSyntaxErrors(code)).toEqual([]);
      expect(getStringLiterals(code)).toEqual(
        expect.arrayContaining([
          `title ${text}`,
          `description ${text}`,
          `label ${text}`,
          `helper ${text}`,
          `placeholder ${text}`,
          `contract ${text}`,
        ])
      );
      expect(getCodeShape(code)).toBe(baselineFormShape);
    });
  });

  describe('identifiers', () => {
    it('refuses a network config export name that is not an identifier', async () => {
      const badNetwork = { ...networkConfig, exportConstName: 'net; doSomething()' };

      await expect(generator.generateMainTsx(badNetwork)).rejects.toThrow(
        'Network config export name must be a valid identifier'
      );
      await expect(
        generator.generateFormComponent(
          createMinimalFormConfig('transfer'),
          createMinimalContractSchema('transfer', 'evm'),
          badNetwork,
          'transfer'
        )
      ).rejects.toThrow('Network config export name must be a valid identifier');
    });
  });
});
