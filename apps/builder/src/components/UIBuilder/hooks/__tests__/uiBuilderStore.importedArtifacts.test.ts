import { beforeEach, describe, expect, it } from 'vitest';

import type { ContractSchema } from '@openzeppelin/ui-types';

import type { BuilderFormConfig } from '../../../../core/types/FormTypes';
import { STEP_INDICES } from '../../constants/stepIndices';
import { isArtifactsUploadRequired, uiBuilderStore } from '../uiBuilderStore';

const formConfig = {
  id: 'increment',
  functionId: 'increment',
  contractAddress: '0200aabbccdd',
  title: 'Increment counter',
  fields: [],
  layout: { columns: 1, spacing: 'normal', labelPosition: 'top' },
  validation: { mode: 'onChange', showErrors: 'inline' },
} as unknown as BuilderFormConfig;

function savedMidnightConfig(overrides: Record<string, unknown> = {}) {
  return {
    ecosystem: 'midnight' as const,
    networkId: 'midnight-testnet',
    contractAddress: '0200aabbccdd',
    functionId: 'increment',
    formConfig,
    executionConfig: { method: 'eoa' as const, allowAny: true },
    contractDefinition: 'export type Circuits = {}',
    ...overrides,
  };
}

describe('uiBuilderStore.loadContractUI with imported configurations', () => {
  beforeEach(() => {
    uiBuilderStore.resetWizard();
  });

  it('opens an imported entry without artifacts at the contract step', () => {
    uiBuilderStore.loadContractUI(
      'id-1',
      savedMidnightConfig({ contractArtifactsRemovedOnImport: true })
    );

    const state = uiBuilderStore.getState();
    expect(state.currentStepIndex).toBe(STEP_INDICES.CONTRACT_DEFINITION);
    expect(isArtifactsUploadRequired(state)).toBe(true);
    // Nothing is loaded until the user uploads the artifacts again.
    expect(state.needsContractDefinitionLoad).toBe(false);
    expect(state.contractState.contractDefinitionArtifacts).toBeNull();
  });

  it('keeps the saved function and form setup to apply after the upload', () => {
    uiBuilderStore.loadContractUI(
      'id-1',
      savedMidnightConfig({ contractArtifactsRemovedOnImport: true })
    );

    const state = uiBuilderStore.getState();
    expect(state.selectedFunction).toBe('increment');
    expect(state.formConfig?.title).toBe('Increment counter');
    expect(state.formConfig?.executionConfig).toEqual({ method: 'eoa', allowAny: true });
  });

  it('stops requiring the upload once the contract has loaded', () => {
    uiBuilderStore.loadContractUI(
      'id-1',
      savedMidnightConfig({ contractArtifactsRemovedOnImport: true })
    );

    uiBuilderStore.updateState((state) => ({
      contractState: {
        ...state.contractState,
        schema: { functions: [] } as unknown as ContractSchema,
      },
    }));

    expect(isArtifactsUploadRequired(uiBuilderStore.getState())).toBe(false);
  });

  it('treats a flagged entry as normal once its artifacts were uploaded and saved', () => {
    uiBuilderStore.loadContractUI(
      'id-1',
      savedMidnightConfig({
        contractArtifactsRemovedOnImport: true,
        contractDefinitionArtifacts: { privateStateId: 'counter', originalZipData: 'UEsDBA==' },
      })
    );

    const state = uiBuilderStore.getState();
    expect(isArtifactsUploadRequired(state)).toBe(false);
    expect(state.currentStepIndex).toBe(STEP_INDICES.FORM_CUSTOMIZATION);
  });

  it('opens entries that were not imported without artifacts as before', () => {
    uiBuilderStore.loadContractUI(
      'id-2',
      savedMidnightConfig({
        ecosystem: 'evm',
        networkId: 'ethereum-sepolia',
        contractAddress: '0xabc',
      })
    );

    const state = uiBuilderStore.getState();
    expect(isArtifactsUploadRequired(state)).toBe(false);
    expect(state.currentStepIndex).toBe(STEP_INDICES.FORM_CUSTOMIZATION);
    expect(state.needsContractDefinitionLoad).toBe(true);
  });

  it('clears the requirement when the user switches network', () => {
    uiBuilderStore.loadContractUI(
      'id-1',
      savedMidnightConfig({ contractArtifactsRemovedOnImport: true })
    );

    uiBuilderStore.resetDownstreamSteps('network');

    expect(uiBuilderStore.getState().requiresArtifactsUpload).toBe(false);
  });
});
