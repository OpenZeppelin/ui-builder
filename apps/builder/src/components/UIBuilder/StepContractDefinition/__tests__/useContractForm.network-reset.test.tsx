import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { useContractForm } from '../hooks/useContractForm';

type Props = Parameters<typeof useContractForm>[0];

const SAVED_ADDRESS = `0200${'cd'.repeat(32)}`;

/** Renders the hook and records the address value of every render. */
function renderContractForm(networkId: string | null) {
  const props: Props = {
    runtime: null,
    existingFormValues: { contractAddress: SAVED_ADDRESS, privateStateId: 'counter-state' },
    loadedConfigurationId: 'config-1',
    networkId,
    contractDefinitionSource: null,
    contractDefinitionJson: null,
    contractError: null,
  };
  const seenAddresses: Array<string | undefined> = [];
  const hook = renderHook(
    (p: Props) => {
      const form = useContractForm(p);
      seenAddresses.push(form.contractAddressValue);
      return form;
    },
    { initialProps: props }
  );
  return { ...hook, props, seenAddresses };
}

describe('useContractForm network changes', () => {
  it('keeps a loaded configuration when the network resolves after mount', () => {
    const { result, rerender, props, seenAddresses } = renderContractForm(null);

    rerender({ ...props, networkId: 'midnight-testnet' });

    // A render without the address would make the contract step drop the saved setup.
    expect(seenAddresses).not.toContain(undefined);
    expect(result.current.contractAddressValue).toBe(SAVED_ADDRESS);
  });

  it('clears the form when the user switches to another network', () => {
    const { result, rerender, props } = renderContractForm('midnight-testnet');

    rerender({ ...props, networkId: 'midnight-preview', loadedConfigurationId: null });

    expect(result.current.contractAddressValue).toBeUndefined();
  });
});
