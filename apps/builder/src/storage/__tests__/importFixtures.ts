/**
 * Export-file fixtures shaped like what `ContractUIStorage.export()` writes.
 */

export function createExportedEvmRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: 'original-id',
    title: 'USDC - transfer',
    ecosystem: 'evm',
    networkId: 'ethereum-sepolia',
    contractAddress: '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238',
    functionId: 'transfer_address_uint256',
    formConfig: {
      id: 'transfer_address_uint256',
      title: 'Transfer',
      description: 'Send tokens',
      functionId: 'transfer_address_uint256',
      contractAddress: '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238',
      fields: [
        {
          id: 'field-1',
          name: 'to',
          label: 'Recipient',
          type: 'blockchain-address',
          placeholder: '0x...',
          helperText: 'Who receives the tokens',
          validation: { required: true },
          originalParameterType: 'address',
          width: 'full',
        },
      ],
      layout: { columns: 1, spacing: 'normal', labelPosition: 'top' },
      validation: { mode: 'onChange', showErrors: 'inline' },
      submitButton: { text: 'Submit', loadingText: 'Processing...', position: 'right' },
      theme: {},
      executionConfig: { method: 'eoa', allowAny: true },
      uiKitConfig: { kitName: 'rainbowkit', kitConfig: { appName: 'My App' } },
    },
    executionConfig: { method: 'eoa', allowAny: true },
    uiKitConfig: {
      kitName: 'rainbowkit',
      kitConfig: { appName: 'My App', learnMoreUrl: 'https://openzeppelin.com' },
    },
    metadata: { isManuallyRenamed: false },
    contractDefinition: '[{"type":"function","name":"transfer"}]',
    contractDefinitionOriginal: '[{"type":"function","name":"transfer"}]',
    contractDefinitionSource: 'fetched',
    contractDefinitionMetadata: {
      fetchedFrom: 'https://sourcify.dev',
      contractName: 'FiatTokenProxy',
      verificationStatus: 'verified',
      fetchTimestamp: '2026-11-30T10:00:00.000Z',
      definitionHash: 'abc123',
    },
    createdAt: '2026-11-30T10:00:00.000Z',
    updatedAt: '2026-11-30T11:00:00.000Z',
    ...overrides,
  };
}

export function createExportedMidnightRecord(overrides: Record<string, unknown> = {}) {
  return createExportedEvmRecord({
    title: 'Counter - increment',
    ecosystem: 'midnight',
    networkId: 'midnight-testnet',
    contractAddress: '0200aabbccdd',
    functionId: 'increment',
    formConfig: {
      ...createExportedEvmRecord().formConfig,
      id: 'increment',
      functionId: 'increment',
      contractAddress: '0200aabbccdd',
      fields: [],
      uiKitConfig: undefined,
    },
    uiKitConfig: undefined,
    contractDefinitionSource: undefined,
    contractDefinitionMetadata: undefined,
    contractDefinitionArtifacts: {
      privateStateId: 'counter-state',
      trimmedZipBase64: 'UEsDBAoAAAAAAA==',
    },
    ...overrides,
  });
}

export function toExportFile(...configurations: unknown[]): string {
  return JSON.stringify({
    version: '1.0.0',
    exportedAt: '2026-12-01T00:00:00.000Z',
    configurations,
  });
}
