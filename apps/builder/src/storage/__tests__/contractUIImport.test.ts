import { describe, expect, it } from 'vitest';

import {
  ARTIFACTS_REMOVED_ON_IMPORT_KEY,
  ContractUIImportError,
  parseContractUIExport,
  wereArtifactsRemovedOnImport,
} from '../contractUIImport';
import {
  createExportedEvmRecord,
  createExportedMidnightRecord,
  toExportFile,
} from './importFixtures';

function expectImportError(json: string, ...fragments: string[]) {
  let caught: unknown;
  try {
    parseContractUIExport(json);
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(ContractUIImportError);
  for (const fragment of fragments) {
    expect((caught as Error).message).toContain(fragment);
  }
}

describe('parseContractUIExport', () => {
  describe('valid files', () => {
    it('keeps the fields of a normal EVM configuration', () => {
      const exported = createExportedEvmRecord();
      const [record] = parseContractUIExport(toExportFile(exported));

      expect(record.title).toBe(exported.title);
      expect(record.ecosystem).toBe('evm');
      expect(record.networkId).toBe(exported.networkId);
      expect(record.contractAddress).toBe(exported.contractAddress);
      expect(record.functionId).toBe(exported.functionId);
      expect(record.formConfig).toEqual(exported.formConfig);
      expect(record.executionConfig).toEqual(exported.executionConfig);
      expect(record.uiKitConfig).toEqual(exported.uiKitConfig);
      expect(record.contractDefinition).toBe(exported.contractDefinition);
      expect(record.contractDefinitionSource).toBe('fetched');
      expect(record.metadata).toEqual({ isManuallyRenamed: false });
      expect(record.contractDefinitionArtifacts).toBeUndefined();
      expect(wereArtifactsRemovedOnImport(record)).toBe(false);
    });

    it('restores dates from their JSON form', () => {
      const [record] = parseContractUIExport(toExportFile(createExportedEvmRecord()));

      expect(record.createdAt).toEqual(new Date('2026-11-30T10:00:00.000Z'));
      expect(record.updatedAt).toEqual(new Date('2026-11-30T11:00:00.000Z'));
      expect(record.contractDefinitionMetadata?.fetchTimestamp).toEqual(
        new Date('2026-11-30T10:00:00.000Z')
      );
    });

    it('drops the original id and unknown top-level fields', () => {
      const [record] = parseContractUIExport(
        toExportFile(createExportedEvmRecord({ unexpected: 'value', anotherOne: { a: 1 } }))
      );

      expect(record).not.toHaveProperty('id');
      expect(record).not.toHaveProperty('unexpected');
      expect(record).not.toHaveProperty('anotherOne');
    });

    it('accepts a configuration saved before a network was chosen', () => {
      const [record] = parseContractUIExport(
        toExportFile(
          createExportedEvmRecord({
            networkId: '',
            contractAddress: '',
            functionId: '',
            metadata: { isManuallyRenamed: true },
          })
        )
      );

      expect(record.networkId).toBe('');
    });

    it('keeps wallet settings with quotes, which the adapters escape on export', () => {
      const uiKitConfig = { kitName: 'rainbowkit', kitConfig: { appName: `Bob's "App"` } };
      const [record] = parseContractUIExport(
        toExportFile(createExportedEvmRecord({ uiKitConfig }))
      );

      expect(record.uiKitConfig).toEqual(uiKitConfig);
    });

    it('keeps unicode text as-is', () => {
      const title = 'Überweisung 送金 🚀';
      const [record] = parseContractUIExport(toExportFile(createExportedEvmRecord({ title })));

      expect(record.title).toBe(title);
    });
  });

  describe('contract artifacts', () => {
    it('drops contract definition artifacts and flags the record', () => {
      const [record] = parseContractUIExport(toExportFile(createExportedMidnightRecord()));

      expect(record.contractDefinitionArtifacts).toBeUndefined();
      expect(record.metadata?.[ARTIFACTS_REMOVED_ON_IMPORT_KEY]).toBe(true);
      expect(wereArtifactsRemovedOnImport(record)).toBe(true);
      // The saved function and form setup are kept for after the re-upload.
      expect(record.functionId).toBe('increment');
      expect(record.formConfig.functionId).toBe('increment');
    });

    it('does not flag records whose artifacts object is empty', () => {
      const [record] = parseContractUIExport(
        toExportFile(createExportedEvmRecord({ contractDefinitionArtifacts: {} }))
      );

      expect(wereArtifactsRemovedOnImport(record)).toBe(false);
    });

    it('keeps the flag when a flagged record is exported and imported again', () => {
      const reExported = createExportedMidnightRecord({
        contractDefinitionArtifacts: undefined,
        metadata: { [ARTIFACTS_REMOVED_ON_IMPORT_KEY]: true },
      });
      const [record] = parseContractUIExport(toExportFile(reExported));

      expect(wereArtifactsRemovedOnImport(record)).toBe(true);
    });
  });

  describe('wallet config code', () => {
    it('drops custom wallet config code at the record and form level', () => {
      const exported = createExportedEvmRecord();
      const withCode = {
        ...exported,
        uiKitConfig: { ...exported.uiKitConfig, customCode: 'export default {};' },
        formConfig: {
          ...exported.formConfig,
          uiKitConfig: { ...exported.formConfig.uiKitConfig, customCode: 'export default {};' },
        },
      };
      const [record] = parseContractUIExport(toExportFile(withCode));

      expect(record.uiKitConfig).toEqual(exported.uiKitConfig);
      expect(record.uiKitConfig).not.toHaveProperty('customCode');
      expect(record.formConfig).not.toHaveProperty('uiKitConfig.customCode');
    });
  });

  describe('invalid files', () => {
    it('rejects text that is not JSON', () => {
      expectImportError('not json', 'not valid JSON');
    });

    it('rejects JSON that is not an export file', () => {
      expectImportError(JSON.stringify({ hello: 'world' }), 'not a Contract UI export file');
      expectImportError(
        JSON.stringify({ version: '1.0.0', configurations: 'nope' }),
        'configurations'
      );
    });

    it.each([
      ['an unknown ecosystem', { ecosystem: 'unknown-chain' }, 'ecosystem'],
      ['a title over the length limit', { title: 'x'.repeat(100_001) }, 'title'],
      ['a non-string title', { title: 42 }, 'title'],
      ['a network id with spaces', { networkId: 'ethereum mainnet' }, 'networkId'],
      ['a missing form config', { formConfig: undefined }, 'formConfig'],
      [
        'an EOA address over the length limit',
        {
          executionConfig: {
            method: 'eoa',
            allowAny: false,
            specificAddress: 'x'.repeat(100_001),
          },
        },
        'executionConfig.specificAddress: EOA address is too long',
      ],
      [
        'an unknown execution method',
        { executionConfig: { method: 'other' } },
        'executionConfig.method',
      ],
      [
        'an unknown wallet kit',
        { uiKitConfig: { kitName: 'other-kit', kitConfig: {} } },
        'uiKitConfig.kitName',
      ],
    ])('rejects a record with %s', (_description, overrides, path) => {
      expectImportError(
        toExportFile(createExportedEvmRecord(overrides)),
        'Nothing was imported',
        'Configuration 1',
        path
      );
    });

    it('rejects a field with a non-identifier type', () => {
      const exported = createExportedEvmRecord();
      const fields = [{ ...exported.formConfig.fields[0], type: 'text field' }];
      expectImportError(
        toExportFile({ ...exported, formConfig: { ...exported.formConfig, fields } }),
        'formConfig.fields.0.type'
      );
    });

    it('imports nothing when one of several records is invalid', () => {
      const json = toExportFile(
        createExportedEvmRecord(),
        createExportedEvmRecord({ title: 'Broken one', ecosystem: 'nope' })
      );

      expectImportError(json, 'Configuration 2 ("Broken one")', 'ecosystem');
    });

    it('lists at most three problems', () => {
      const broken = Array.from({ length: 5 }, () =>
        createExportedEvmRecord({ ecosystem: 'nope' })
      );

      expectImportError(toExportFile(...broken), 'Configuration 3', 'and 2 more');
    });
  });
});
