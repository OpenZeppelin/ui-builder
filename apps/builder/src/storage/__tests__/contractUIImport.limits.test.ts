import { describe, expect, it } from 'vitest';

import { parseContractUIExport } from '../contractUIImport';
import {
  createExportedEvmRecord,
  createExportedMidnightRecord,
  toExportFile,
} from './importFixtures';

// The caps in contractUIImport.ts: free-form lists and maps, and settings objects.
const MAX_ENTRIES = 10_000;
const MAX_SETTINGS = 200;

const TOO_MANY_ENTRIES = `Too many entries (at most ${MAX_ENTRIES})`;
const TOO_MANY_SETTINGS = `Too many entries (at most ${MAX_SETTINGS})`;
const TOO_MANY_ITEMS = `Array must contain at most ${MAX_ENTRIES} element(s)`;

// Each oversized collection starts with an invalid item. Reporting the size instead of
// that item shows the size is checked before any item is.
const TOO_LONG = 'x'.repeat(100_001);

function keys(count: number, value: unknown = 0): Record<string, unknown> {
  return Object.fromEntries(Array.from({ length: count }, (_, index) => [`k${index}`, value]));
}

const base = createExportedEvmRecord();
const form = base.formConfig;
const field = form.fields[0];
const relayerExecution = { method: 'relayer', serviceUrl: 'https://relayer.example.com' };

function importMessage(record: unknown): string {
  try {
    parseContractUIExport(toExportFile(record));
    return 'imported';
  } catch (error) {
    return (error as Error).message;
  }
}

describe('parseContractUIExport collection sizes', () => {
  it.each([
    {
      collection: 'a list in a form field',
      record: {
        ...base,
        formConfig: {
          ...form,
          fields: [{ ...field, options: [TOO_LONG, ...Array(MAX_ENTRIES).fill(0)] }],
        },
      },
      problem: `formConfig.fields.0.options: ${TOO_MANY_ITEMS}`,
    },
    {
      collection: 'a map in a form field',
      record: {
        ...base,
        formConfig: {
          ...form,
          fields: [{ ...field, validation: { bad: TOO_LONG, ...keys(MAX_ENTRIES) } }],
        },
      },
      problem: `formConfig.fields.0.validation: ${TOO_MANY_ENTRIES}`,
    },
    {
      collection: 'a map nested in a list',
      record: {
        ...base,
        formConfig: { ...form, theme: { x: [{ bad: TOO_LONG, ...keys(MAX_ENTRIES) }] } },
      },
      problem: `formConfig.theme.x.0: ${TOO_MANY_ENTRIES}`,
    },
    {
      collection: 'the settings of a form field',
      record: {
        ...base,
        formConfig: { ...form, fields: [{ ...field, label: TOO_LONG, ...keys(MAX_SETTINGS) }] },
      },
      problem: `formConfig.fields.0: ${TOO_MANY_SETTINGS}`,
    },
    {
      collection: 'the form settings',
      record: { ...base, formConfig: { ...form, title: TOO_LONG, ...keys(MAX_SETTINGS) } },
      problem: `formConfig: ${TOO_MANY_SETTINGS}`,
    },
    {
      collection: 'the wallet kit settings',
      record: {
        ...base,
        uiKitConfig: {
          kitName: 'rainbowkit',
          kitConfig: { appName: TOO_LONG, ...keys(MAX_SETTINGS) },
        },
      },
      problem: `uiKitConfig.kitConfig: ${TOO_MANY_SETTINGS}`,
    },
    {
      collection: 'the relayer details',
      record: {
        ...base,
        executionConfig: {
          ...relayerExecution,
          relayer: { name: TOO_LONG, ...keys(MAX_SETTINGS) },
        },
      },
      problem: `executionConfig.relayer: ${TOO_MANY_SETTINGS}`,
    },
    {
      collection: 'the transaction options',
      record: {
        ...base,
        executionConfig: {
          ...relayerExecution,
          transactionOptions: { bad: TOO_LONG, ...keys(MAX_SETTINGS) },
        },
      },
      problem: `executionConfig.transactionOptions: ${TOO_MANY_SETTINGS}`,
    },
    {
      collection: 'the contract artifacts',
      record: createExportedMidnightRecord({ contractDefinitionArtifacts: keys(MAX_SETTINGS + 1) }),
      problem: `contractDefinitionArtifacts: ${TOO_MANY_SETTINGS}`,
    },
  ])('rejects one entry too many in $collection', ({ record, problem }) => {
    expect(importMessage(record)).toContain(`: ${problem}.`);
  });

  it('imports collections that are exactly at their cap', () => {
    const record = {
      ...base,
      formConfig: {
        ...form,
        fields: [{ ...field, options: Array(MAX_ENTRIES).fill(0), validation: keys(MAX_ENTRIES) }],
      },
      uiKitConfig: { kitName: 'rainbowkit', kitConfig: keys(MAX_SETTINGS) },
      executionConfig: { ...relayerExecution, transactionOptions: keys(MAX_SETTINGS) },
    };

    expect(importMessage(record)).toBe('imported');
  });
});

describe('parseContractUIExport text limits', () => {
  describe.each(['contractAddress', 'title', 'functionId'])('%s', (key) => {
    const oversized = { [key]: 'x'.repeat(2_001) };
    const problem = 'String must contain at most 2000 character(s)';

    it('rejects oversized values on the record', () => {
      expect(importMessage({ ...base, ...oversized })).toContain(`: ${key}: ${problem}`);
    });

    it('rejects oversized values on the form', () => {
      expect(importMessage({ ...base, formConfig: { ...form, ...oversized } })).toContain(
        `formConfig.${key}: ${problem}`
      );
    });
  });

  it('accepts values at the limit and longer descriptions', () => {
    const value = 'x'.repeat(2_000);
    const values = { contractAddress: value, title: value, functionId: value };
    const formConfig = { ...form, ...values, description: 'x'.repeat(100_000) };
    expect(importMessage({ ...base, ...values, formConfig })).toBe('imported');
  });

  it('shortens deep paths while keeping the failing field and reason', () => {
    let theme: unknown = { color: TOO_LONG };
    for (let i = 0; i < 40; i++) theme = { nested: theme };

    const message = importMessage({ ...base, formConfig: { ...form, theme } });
    expect(message).toContain('formConfig.theme.');
    expect(message).toContain('…');
    expect(message).toContain('.color: String must contain at most 100000 character(s)');
    expect(message.length).toBeLessThan(300);
  });
});
