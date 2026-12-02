import { describe, expect, it } from 'vitest';

import { parseContractUIExport, wereArtifactsRemovedOnImport } from '../contractUIImport';
import { toExportFile } from './importFixtures';
import { EXECUTION_SETUPS, saveLikeBuilder, SETUP_BY_ECOSYSTEM } from './savedShapes';

type SavedRecord = {
  title: string;
  formConfig: { executionConfig?: Record<string, unknown> } & Record<string, unknown>;
  executionConfig?: Record<string, unknown>;
  uiKitConfig?: unknown;
};

// How the import normalizes half-finished values; everything else comes back as saved.
const IMPORT_NORMALIZATION: Record<string, Record<string, unknown>> = {
  'EOA, specific account half typed': { specificAddress: '0x1c7D' },
  'relayer URL half typed': { serviceUrl: '' },
};

describe('importing what the builder saves', () => {
  describe.each(Object.entries(SETUP_BY_ECOSYSTEM))('%s', (ecosystem, setup) => {
    it.each(Object.entries(EXECUTION_SETUPS))(
      'imports a record saved with %s',
      (name, execution) => {
        const saved = saveLikeBuilder({ ...setup, execution }) as SavedRecord;

        const [record] = parseContractUIExport(toExportFile(saved));
        const importedFormConfig = record.formConfig as unknown as SavedRecord['formConfig'];

        const expectedExecution = { ...saved.executionConfig, ...IMPORT_NORMALIZATION[name] };
        expect(record.ecosystem).toBe(ecosystem);
        expect(record.title).toBe(saved.title);
        expect(record.executionConfig).toEqual(expectedExecution);
        expect(importedFormConfig.executionConfig).toEqual(expectedExecution);
        const { executionConfig: _, ...savedForm } = saved.formConfig;
        const { executionConfig: __, ...importedForm } = importedFormConfig;
        expect(importedForm).toEqual(savedForm);
        expect(record.uiKitConfig).toEqual(saved.uiKitConfig);
        expect(wereArtifactsRemovedOnImport(record)).toBe(!!setup.artifacts);
      }
    );

    it('imports a record saved before the contract was loaded', () => {
      const saved = saveLikeBuilder({
        ...setup,
        contractAddress: '',
        functionId: '',
        title: 'New Contract UI',
        fields: [],
        uiKitConfig: undefined,
        definition: undefined,
        definitionSource: undefined,
        definitionMetadata: undefined,
        artifacts: undefined,
      });

      const [record] = parseContractUIExport(toExportFile(saved));

      expect(record.title).toBe('New Contract UI');
      expect(record.formConfig.fields).toEqual([]);
    });
  });
});
