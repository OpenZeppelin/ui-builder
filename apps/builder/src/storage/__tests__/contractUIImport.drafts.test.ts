import { afterEach, describe, expect, it, vi } from 'vitest';

import { parseContractUIExport } from '../contractUIImport';
import { createExportedEvmRecord, toExportFile } from './importFixtures';

const RELAYER_DRAFT = {
  method: 'relayer',
  serviceUrl: '',
  relayer: {},
  transactionOptions: { speed: 'fast' },
};

/** Puts the same execution config at the record and form level, as autosave does. */
function withExecutionConfig(executionConfig: unknown) {
  const exported = createExportedEvmRecord();
  return { ...exported, executionConfig, formConfig: { ...exported.formConfig, executionConfig } };
}

// The builder stores its full form config, which carries these settings too.
type StoredFormConfig = Record<string, unknown> & {
  contractAddress: string;
  executionConfig?: unknown;
  uiKitConfig?: unknown;
};

function importOne(record: unknown) {
  const [imported] = parseContractUIExport(toExportFile(record));
  return { ...imported, formConfig: imported.formConfig as unknown as StoredFormConfig };
}

describe('parseContractUIExport with drafts the builder saves', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  describe('relayer execution', () => {
    it('imports a relayer draft with no URL and no relayer picked', () => {
      const record = importOne(withExecutionConfig(RELAYER_DRAFT));

      expect(record.executionConfig).toEqual(RELAYER_DRAFT);
      expect(record.formConfig.executionConfig).toEqual(RELAYER_DRAFT);
    });

    it('fills in a missing relayer and URL', () => {
      const record = importOne(withExecutionConfig({ method: 'relayer' }));

      expect(record.executionConfig).toEqual({ method: 'relayer', serviceUrl: '', relayer: {} });
    });

    it('keeps a web URL and a picked relayer', () => {
      const complete = {
        ...RELAYER_DRAFT,
        serviceUrl: 'https://relayer.example.com',
        relayer: {
          relayerId: 'r1',
          name: 'Relayer',
          address: '0xabc',
          network: 'sepolia',
          paused: false,
        },
      };
      const record = importOne(withExecutionConfig(complete));

      expect(record.executionConfig).toEqual(complete);
      expect(record.formConfig.executionConfig).toEqual(complete);
    });

    it.each([
      'relayer.example',
      'https:/',
      'ftp://relayer.example.com',
      'mailto:team@example.com',
      'file:///relayer',
    ])('imports the service URL %j as empty, at the record and form level', (serviceUrl) => {
      const record = importOne(withExecutionConfig({ ...RELAYER_DRAFT, serviceUrl }));

      expect(record.executionConfig).toMatchObject({ serviceUrl: '' });
      expect(record.formConfig.executionConfig).toMatchObject({ serviceUrl: '' });
    });
  });

  describe('EOA execution', () => {
    it('trims the specific account address', () => {
      const record = importOne(
        withExecutionConfig({ method: 'eoa', allowAny: false, specificAddress: ' 0xabc \n' })
      );

      expect(record.executionConfig).toEqual({
        method: 'eoa',
        allowAny: false,
        specificAddress: '0xabc',
      });
    });

    it('keeps a half-typed specific account address', () => {
      const record = importOne(
        withExecutionConfig({ method: 'eoa', allowAny: false, specificAddress: '0x12' })
      );

      expect(record.formConfig.executionConfig).toMatchObject({ specificAddress: '0x12' });
    });
  });

  describe('typed values', () => {
    it('keeps the contract address as typed', () => {
      const contractAddress = `0x12 "draft"`;
      const exported = createExportedEvmRecord();
      const record = importOne({
        ...exported,
        contractAddress,
        formConfig: { ...exported.formConfig, contractAddress },
      });

      expect(record.contractAddress).toBe(contractAddress);
      expect(record.formConfig.contractAddress).toBe(contractAddress);
    });

    it('imports a wallet setting link that is not a web URL as empty', () => {
      const exported = createExportedEvmRecord();
      const uiKitConfig = {
        kitName: 'rainbowkit',
        kitConfig: { appName: 'My App', learnMoreUrl: 'data:text/plain,hello' },
      };
      const record = importOne({
        ...exported,
        uiKitConfig,
        formConfig: { ...exported.formConfig, uiKitConfig },
      });

      const expected = {
        kitName: 'rainbowkit',
        kitConfig: { appName: 'My App', learnMoreUrl: '' },
      };
      expect(record.uiKitConfig).toEqual(expected);
      expect(record.formConfig.uiKitConfig).toEqual(expected);
    });
  });

  describe('dates saved as invalid dates', () => {
    it('sets missing creation and update dates to the import time', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-02T12:00:00.000Z'));

      const record = importOne(createExportedEvmRecord({ createdAt: null, updatedAt: null }));

      expect(record.createdAt).toEqual(new Date('2026-12-02T12:00:00.000Z'));
      expect(record.updatedAt).toEqual(new Date('2026-12-02T12:00:00.000Z'));
    });

    it('drops a fetch time saved as an invalid date', () => {
      const exported = createExportedEvmRecord();
      const record = importOne({
        ...exported,
        contractDefinitionMetadata: {
          ...exported.contractDefinitionMetadata,
          fetchTimestamp: null,
        },
      });

      expect(record.contractDefinitionMetadata).not.toHaveProperty('fetchTimestamp');
      expect(record.contractDefinitionMetadata?.contractName).toBe('FiatTokenProxy');
    });
  });
});
