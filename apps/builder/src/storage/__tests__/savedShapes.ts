/**
 * Builds export files through the builder's own save path, so the import tests run
 * against the shapes the builder really stores: the autosave config builder, the
 * execution-method form mapping and the record preparation used by autosave.
 */
import type {
  ContractDefinitionMetadata,
  FormFieldType,
  UiKitConfiguration,
} from '@openzeppelin/ui-types';

import { buildConfigurationObject } from '../../components/UIBuilder/hooks/builder/autoSave/configBuilder';
import type { ExecutionMethodFormData } from '../../components/UIBuilder/StepFormCustomization/types';
import {
  ensureCompleteConfig,
  mapFormDataToExecutionConfig,
} from '../../components/UIBuilder/StepFormCustomization/utils/executionUtils';
import { ContractUIStorage } from '../ContractUIStorage';

type BuilderState = Parameters<typeof buildConfigurationObject>[0];

/** What the user had set up in the wizard when the builder saved the record. */
export interface WizardSetup {
  ecosystem: string;
  networkId: string;
  contractAddress: string;
  functionId: string;
  title: string;
  fields: Partial<FormFieldType>[];
  uiKitConfig?: UiKitConfiguration;
  /** Values of the execution-method form, as the user left them. */
  execution?: ExecutionMethodFormData;
  definition?: string;
  definitionSource?: 'fetched' | 'manual';
  definitionMetadata?: ContractDefinitionMetadata;
  artifacts?: Record<string, unknown>;
}

const FIELD_DEFAULTS: Partial<FormFieldType> = {
  placeholder: '',
  helperText: '',
  validation: { required: true },
  width: 'full',
  isHidden: false,
  isHardcoded: false,
  readOnly: false,
};

/** Saves the setup the way autosave does and returns the record as an export holds it. */
export function saveLikeBuilder(setup: WizardSetup): unknown {
  const executionConfig = setup.execution
    ? ensureCompleteConfig(mapFormDataToExecutionConfig(setup.execution))
    : undefined;
  const state = {
    selectedEcosystem: setup.ecosystem,
    selectedNetworkConfigId: setup.networkId,
    selectedFunction: setup.functionId,
    contractState: { address: setup.contractAddress },
    formConfig: {
      functionId: setup.functionId,
      contractAddress: setup.contractAddress,
      title: setup.title,
      fields: setup.fields.map((field) => ({ ...FIELD_DEFAULTS, ...field })),
      executionConfig,
      uiKitConfig: setup.uiKitConfig,
    },
  } as unknown as BuilderState;

  const record = ContractUIStorage.prepareRecordWithDefinition(
    { ...buildConfigurationObject(state, setup.title), metadata: { isManuallyRenamed: false } },
    setup.definition,
    setup.definitionSource,
    setup.definitionMetadata,
    setup.definition,
    setup.artifacts
  );
  const now = new Date('2026-12-01T10:00:00.000Z');
  // Same serialization as ContractUIStorage.export().
  return JSON.parse(JSON.stringify({ ...record, id: 'saved-id', createdAt: now, updatedAt: now }));
}

const EVM_ADDRESS = '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238';

/** One typical saved setup per ecosystem the builder supports. */
export const SETUP_BY_ECOSYSTEM: Record<string, WizardSetup> = {
  evm: {
    ecosystem: 'evm',
    networkId: 'ethereum-sepolia',
    contractAddress: EVM_ADDRESS,
    functionId: 'transfer_address_uint256',
    title: 'USDC - transfer',
    fields: [
      {
        id: 'f1',
        name: 'to',
        label: 'To',
        type: 'blockchain-address',
        originalParameterType: 'address',
      },
      {
        id: 'f2',
        name: 'amount',
        label: 'Amount',
        type: 'bigint',
        originalParameterType: 'uint256',
      },
    ],
    uiKitConfig: {
      kitName: 'rainbowkit',
      kitConfig: { showInjectedConnector: false, appName: 'My App', learnMoreUrl: '' },
    },
    definition: '[{"type":"function","name":"transfer"}]',
    definitionSource: 'fetched',
    definitionMetadata: {
      fetchedFrom: 'https://sourcify.dev',
      verificationStatus: 'verified',
      fetchTimestamp: new Date('2026-12-01T09:00:00.000Z'),
      definitionHash: 'abc123',
    },
  },
  stellar: {
    ecosystem: 'stellar',
    networkId: 'stellar-testnet',
    contractAddress: 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC',
    functionId: 'transfer',
    title: 'Token - transfer',
    fields: [
      {
        id: 'f1',
        name: 'from',
        label: 'From',
        type: 'blockchain-address',
        originalParameterType: 'Address',
      },
      { id: 'f2', name: 'amount', label: 'Amount', type: 'bigint', originalParameterType: 'i128' },
    ],
    uiKitConfig: { kitName: 'stellar-wallets-kit', kitConfig: {} },
    definition: '[{"name":"transfer","inputs":[]}]',
    definitionSource: 'fetched',
    definitionMetadata: {
      fetchedFrom: 'https://soroban-testnet.stellar.org',
      verificationStatus: 'unknown',
    },
  },
  polkadot: {
    ecosystem: 'polkadot',
    networkId: 'polkadot-hub-testnet',
    contractAddress: EVM_ADDRESS,
    functionId: 'store_uint256',
    title: 'Storage - store',
    fields: [
      { id: 'f1', name: 'num', label: 'Num', type: 'bigint', originalParameterType: 'uint256' },
    ],
    uiKitConfig: { kitName: 'rainbowkit', kitConfig: { showInjectedConnector: true } },
    definition: '[{"type":"function","name":"store"}]',
    definitionSource: 'manual',
  },
  midnight: {
    ecosystem: 'midnight',
    networkId: 'midnight-testnet',
    contractAddress: `0200${'ab'.repeat(32)}`,
    functionId: 'increment',
    title: 'Counter - increment',
    fields: [
      {
        id: 'f1',
        name: 'amount',
        label: 'Amount',
        type: 'bigint',
        originalParameterType: 'Uint<64>',
      },
    ],
    uiKitConfig: { kitName: 'custom', kitConfig: {} },
    definition: 'export type Circuits<T> = { increment(context: any, amount: bigint): any };',
    definitionSource: 'manual',
    definitionMetadata: { fetchedFrom: 'local', verificationStatus: 'unknown' },
    artifacts: { privateStateId: 'counter-state', trimmedZipBase64: 'UEsDBAoAAAAAAA==' },
  },
};

/** Execution-method form states the builder saves, including half-finished ones. */
export const EXECUTION_SETUPS: Record<string, ExecutionMethodFormData> = {
  'EOA, any account': { executionMethodType: 'eoa', eoaOption: 'any', specificEoaAddress: '' },
  'EOA, specific account': {
    executionMethodType: 'eoa',
    eoaOption: 'specific',
    specificEoaAddress: EVM_ADDRESS,
  },
  'EOA, specific account half typed': {
    executionMethodType: 'eoa',
    eoaOption: 'specific',
    specificEoaAddress: '0x1c7D ',
  },
  'relayer chosen, nothing entered': { executionMethodType: 'relayer', relayerServiceUrl: '' },
  'relayer URL half typed': { executionMethodType: 'relayer', relayerServiceUrl: 'https:/' },
  'relayer URL entered, no relayer picked': {
    executionMethodType: 'relayer',
    relayerServiceUrl: 'https://relayer.example.com',
  },
  'relayer picked': {
    executionMethodType: 'relayer',
    relayerServiceUrl: 'https://relayer.example.com',
    selectedRelayerDetails: {
      relayerId: 'sepolia-relayer',
      name: 'Sepolia Relayer',
      address: EVM_ADDRESS,
      network: 'sepolia',
      paused: false,
    },
    transactionOptions: { speed: 'fast' },
  },
  multisig: { executionMethodType: 'multisig' },
};
