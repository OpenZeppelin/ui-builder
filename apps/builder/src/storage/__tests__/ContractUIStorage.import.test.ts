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
