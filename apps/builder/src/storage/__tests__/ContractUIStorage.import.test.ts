import { afterEach, describe, expect, it, vi } from 'vitest';

import { ContractUIImportError, wereArtifactsRemovedOnImport } from '../contractUIImport';
import { ContractUIStorage } from '../ContractUIStorage';
import type { ContractUIRecord } from '../types';
import {
  createExportedEvmRecord,
  createExportedMidnightRecord,
  toExportFile,
} from './importFixtures';

function createStorageWithSpy() {
  const storage = new ContractUIStorage();
  const bulkAdd = vi
    .spyOn(storage, 'bulkAdd')
    .mockImplementation(async (records: ContractUIRecord[]) => records.map((r) => r.id));
  return { storage, bulkAdd };
}

function storedRecords(bulkAdd: ReturnType<typeof createStorageWithSpy>['bulkAdd']) {
  return bulkAdd.mock.calls[0][0] as ContractUIRecord[];
}

describe('ContractUIStorage.import', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(['record', 'form'])('blocks an unconfirmed relayer on the %s', async (location) => {
    const { storage, bulkAdd } = createStorageWithSpy();
    const record = createExportedEvmRecord();
    const executionConfig = {
      method: 'relayer',
      serviceUrl: 'https://relayer.example.org/api',
      relayer: { relayerId: 'saved' },
    };
    const imported =
      location === 'record'
        ? { ...record, executionConfig }
        : { ...record, formConfig: { ...record.formConfig, executionConfig } };

    await expect(storage.import(toExportFile(imported))).rejects.toThrow(/confirm/i);
    expect(bulkAdd).not.toHaveBeenCalled();
  });

  it('reviews distinct origins once before storing any records', async () => {
    const { storage, bulkAdd } = createStorageWithSpy();
    const relayer = (serviceUrl: string) => ({ method: 'relayer', serviceUrl });
    const record = createExportedEvmRecord();
    const json = toExportFile(
      record,
      createExportedEvmRecord({
        executionConfig: relayer('https://trusted.example@OTHER.example:8443/api?token=private'),
        formConfig: {
          ...record.formConfig,
          executionConfig: relayer('http://localhost:8080/path'),
        },
        metadata: { confirmed: true },
      }),
      createExportedEvmRecord({ executionConfig: relayer('https://other.example:8443/other') })
    );
    const confirm = vi.fn(async () => {
      expect(bulkAdd).not.toHaveBeenCalled();
      return true;
    });

    await expect(storage.import(json, confirm)).resolves.toHaveLength(3);
    expect(confirm).toHaveBeenCalledExactlyOnceWith([
      'https://other.example:8443',
      'http://localhost:8080',
    ]);
    expect(bulkAdd).toHaveBeenCalledTimes(1);
  });

  it('cancels the entire batch when the user declines a relayer', async () => {
    const { storage, bulkAdd } = createStorageWithSpy();
    const json = toExportFile(
      createExportedEvmRecord(),
      createExportedEvmRecord({
        executionConfig: { method: 'relayer', serviceUrl: 'https://relayer.example' },
      })
    );
    await expect(storage.import(json, async () => false)).resolves.toEqual([]);
    expect(bulkAdd).not.toHaveBeenCalled();
  });

  it('skips confirmation for empty or discarded relayer URLs', async () => {
    const { storage } = createStorageWithSpy();
    const confirm = vi.fn();
    const json = toExportFile(
      ...['', 'invalid'].map((serviceUrl) =>
        createExportedEvmRecord({
          executionConfig: { method: 'relayer', serviceUrl },
        })
      )
    );
    await expect(storage.import(json, confirm)).resolves.toHaveLength(2);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('stores valid configurations under new ids', async () => {
    const { storage, bulkAdd } = createStorageWithSpy();

    const ids = await storage.import(toExportFile(createExportedEvmRecord()));

    expect(bulkAdd).toHaveBeenCalledTimes(1);
    const [record] = storedRecords(bulkAdd);
    expect(ids).toEqual([record.id]);
    expect(record.id).not.toBe('original-id');
    expect(record.title).toBe('USDC - transfer');
    expect(record.createdAt).toEqual(new Date('2026-11-30T10:00:00.000Z'));
  });

  it('stores nothing and explains why when a record is invalid', async () => {
    const { storage, bulkAdd } = createStorageWithSpy();
    const json = toExportFile(
      createExportedEvmRecord(),
      createExportedEvmRecord({ title: 'Broken', contractAddress: { not: 'a string' } })
    );

    const result = storage.import(json);

    await expect(result).rejects.toBeInstanceOf(ContractUIImportError);
    await expect(result).rejects.toThrow(/Configuration 2 \("Broken"\): contractAddress/);
    expect(bulkAdd).not.toHaveBeenCalled();
  });

  it('explains when the file has no configurations with content', async () => {
    const { storage, bulkAdd } = createStorageWithSpy();
    const empty = createExportedEvmRecord({
      contractAddress: '',
      functionId: '',
      metadata: { isManuallyRenamed: false },
      formConfig: { ...createExportedEvmRecord().formConfig, fields: [] },
    });

    await expect(storage.import(toExportFile(empty))).rejects.toThrow(
      'No configurations with content were found to import.'
    );
    expect(bulkAdd).not.toHaveBeenCalled();
  });

  it('never stores contract definition artifacts', async () => {
    const { storage, bulkAdd } = createStorageWithSpy();

    await storage.import(toExportFile(createExportedMidnightRecord(), createExportedEvmRecord()));

    const [midnight, evm] = storedRecords(bulkAdd);
    expect(midnight.contractDefinitionArtifacts).toBeUndefined();
    expect(wereArtifactsRemovedOnImport(midnight)).toBe(true);
    expect(evm.contractDefinitionArtifacts).toBeUndefined();
    expect(wereArtifactsRemovedOnImport(evm)).toBe(false);
  });

  it('reports storage failures with a generic message', async () => {
    const storage = new ContractUIStorage();
    vi.spyOn(storage, 'bulkAdd').mockRejectedValue(new Error('disk full'));

    await expect(storage.import(toExportFile(createExportedEvmRecord()))).rejects.toThrow(
      'Failed to import configurations'
    );
  });
});
