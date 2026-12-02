/*------------TEMPLATE COMMENT START------------*/
/**
 * Form Component Template
 *
 * Uses a template syntax that's compatible with TypeScript and Prettier:
 * - "@@param-name@@" - Template variable markers (consistent across all templates)
 */
/*------------TEMPLATE COMMENT END------------*/
import { useMemo, useState } from 'react';

import { Card, CardContent } from '@openzeppelin/ui-components';
import { ContractActionBar, ContractStateWidget, TransactionForm } from '@openzeppelin/ui-renderer';
import type {
  ComposerEcosystemRuntime,
  ContractSchema,
  ExecutionConfig,
  RenderFormSchema,
  TransactionFormCapabilities,
} from '@openzeppelin/ui-types';
import { cn } from '@openzeppelin/ui-utils';

export type BuilderAdapter = TransactionFormCapabilities;

// eslint-disable-next-line react-refresh/only-export-components -- template file, non-component exports are intentional
export function toBuilderAdapter(runtime: ComposerEcosystemRuntime | null): BuilderAdapter | null {
  if (!runtime) {
    return null;
  }

  const { addressing, explorer, schema, typeMapping, query, execution, relayer } = runtime;

  return {
    networkConfig: runtime.networkConfig,
    dispose: runtime.dispose.bind(runtime),
    isValidAddress: addressing.isValidAddress.bind(addressing),
    getExplorerUrl: explorer.getExplorerUrl.bind(explorer),
    getExplorerTxUrl: explorer.getExplorerTxUrl?.bind(explorer),
    getWritableFunctions: schema.getWritableFunctions.bind(schema),
    isViewFunction: schema.isViewFunction.bind(schema),
    filterAutoQueryableFunctions: schema.filterAutoQueryableFunctions?.bind(schema),
    getFunctionDecorations: schema.getFunctionDecorations?.bind(schema),
    mapParameterTypeToFieldType: typeMapping.mapParameterTypeToFieldType.bind(typeMapping),
    getCompatibleFieldTypes: typeMapping.getCompatibleFieldTypes.bind(typeMapping),
    generateDefaultField: typeMapping.generateDefaultField.bind(typeMapping),
    getTypeMappingInfo: typeMapping.getTypeMappingInfo.bind(typeMapping),
    getRuntimeFieldBinding: typeMapping.getRuntimeFieldBinding?.bind(typeMapping),
    queryViewFunction: query.queryViewFunction.bind(query),
    formatFunctionResult: query.formatFunctionResult.bind(query),
    getCurrentBlock: query.getCurrentBlock.bind(query),
    formatTransactionData: execution.formatTransactionData.bind(execution),
    signAndBroadcast: execution.signAndBroadcast.bind(execution),
    getSupportedExecutionMethods: execution.getSupportedExecutionMethods.bind(execution),
    validateExecutionConfig: execution.validateExecutionConfig.bind(execution),
    waitForTransactionConfirmation: execution.waitForTransactionConfirmation?.bind(execution),
    getRelayers: relayer.getRelayers.bind(relayer),
    getRelayer: relayer.getRelayer.bind(relayer),
    getNetworkServiceForms: relayer.getNetworkServiceForms.bind(relayer),
    getDefaultServiceConfig: relayer.getDefaultServiceConfig.bind(relayer),
    validateNetworkServiceConfig: relayer.validateNetworkServiceConfig?.bind(relayer),
    testNetworkServiceConnection: relayer.testNetworkServiceConnection?.bind(relayer),
    validateRpcEndpoint: relayer.validateRpcEndpoint?.bind(relayer),
    testRpcConnection: relayer.testRpcConnection?.bind(relayer),
    validateExplorerConfig: relayer.validateExplorerConfig?.bind(relayer),
    testExplorerConnection: relayer.testExplorerConnection?.bind(relayer),
  };
}

// Props for GeneratedForm
interface GeneratedFormProps {
  adapter: BuilderAdapter;
  isWalletConnected?: boolean;
}

/**
 * Generated Transaction Form for @@function-id-comment-text@@
 *
 * This component renders a form for interacting with a blockchain contract.
 * It uses the shared renderer package which ensures consistent behavior
 * with the preview in the builder app.
 */
export default function GeneratedForm({ adapter, isWalletConnected }: GeneratedFormProps) {
  // TODO: Enable this useEffect as a fallback?
  // If the adapter supports runtime schema loading (e.g., via Etherscan)
  // and the injected schema is missing or invalid, this could attempt to load it.
  /*
  const [contractSchema, setContractSchema] = useState<ContractSchema | null>(null);
  */
  const [isWidgetVisible, setIsWidgetVisible] = useState(false);
  const [loadError, _setLoadError] = useState<Error | null>(null);

  // Form schema generated from the builder and transformed by FormSchemaFactory
  // Memoized to maintain stable reference across re-renders and prevent form resets
  /*------------TEMPLATE COMMENT START------------*/
  // This is an empty object that will be replaced at generation time with a properly
  // transformed RenderFormSchema that includes all necessary properties
  /*------------TEMPLATE COMMENT END------------*/
  // @ts-expect-error - Placeholder
  const formSchema: RenderFormSchema = useMemo(() => {
    return {}; /*@@FORM_SCHEMA_JSON@@*/
  }, []);

  // Contract schema injected by generator (loaded or imported by the user)
  // Memoized to maintain stable reference across re-renders and prevent form resets
  /*------------TEMPLATE COMMENT START------------*/
  // This is an empty object that will be replaced at generation time with a properly
  // transformed ContractSchema that includes all necessary properties
  /*------------TEMPLATE COMMENT END------------*/
  // @ts-expect-error - Placeholder
  const contractSchema: ContractSchema = useMemo(() => {
    return {}; /*@@CONTRACT_SCHEMA_JSON@@*/
  }, []);

  // Execution configuration selected in the builder
  // Memoized to maintain stable reference across re-renders
  /*------------TEMPLATE COMMENT START------------*/
  // This will be replaced at generation time with the stringified ExecutionConfig or 'undefined'.
  // Use 'unknown' for the placeholder type. Assign undefined and use comment marker for replacement.
  /*------------TEMPLATE COMMENT END------------*/
  const executionConfig: ExecutionConfig | undefined = useMemo(() => {
    return undefined; /*@@EXECUTION_CONFIG_JSON@@*/
  }, []);

  const contractAddress = formSchema.contractAddress;

  // TODO: Enable this useEffect as a fallback?
  // If the adapter supports runtime schema loading (e.g., via Etherscan)
  // and the injected schema is missing or invalid, this could attempt to load it.
  /*
  useEffect(() => {
    setLoadError(null);
    setContractSchema(null);

    if (contractAddress) {
      adapter
        .loadContract(contractAddress)
        .then(setContractSchema)
        .catch((err: unknown) => {
          // Catch error during contract loading
          logger.error('GeneratedForm', 'Error loading contract schema:', err);
          // Create a new Error object if caught value is not already one
          const errorToSet =
            err instanceof Error ? err : new Error('Failed to load contract state');
          setLoadError(errorToSet);
          setContractSchema(null);
        });
    } else {
      setContractSchema(null);
    }
  }, [contractAddress, adapter]);
  */

  // Decide which schema to use: prioritize injected, fallback maybe later?
  const schemaToUse = contractSchema; // Sticking to injected schema for now

  const toggleWidget = () => {
    setIsWidgetVisible((prev: boolean) => !prev);
  };

  return (
    <div className="space-y-6">
      {/* Contract Action Bar - consistent with builder app */}
      {adapter.networkConfig && (
        <ContractActionBar
          networkConfig={adapter.networkConfig}
          contractAddress={contractAddress}
          onToggleContractState={toggleWidget}
          isWidgetExpanded={isWidgetVisible}
        />
      )}

      <div className="flex gap-4">
        {/* Contract State Widget on the left side - always mounted to prevent remount churn */}
        {contractAddress && (
          <div
            className={cn(
              'shrink-0 transition-all',
              isWidgetVisible ? 'md:w-80 md:mr-6' : 'md:w-0'
            )}
          >
            <div className="sticky top-4">
              <ContractStateWidget
                contractSchema={schemaToUse}
                contractAddress={contractAddress}
                query={adapter}
                schema={adapter}
                isVisible={isWidgetVisible}
                onToggle={toggleWidget}
                error={loadError}
              />
            </div>
          </div>
        )}

        {/* Main form on the right side */}
        <div className="flex-1">
          <Card>
            <CardContent className="space-y-4">
              <TransactionForm
                schema={formSchema}
                contractSchema={contractSchema}
                adapter={adapter}
                isWalletConnected={isWalletConnected}
                executionConfig={executionConfig}
              />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
