import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { ContractUIStorageProvider } from '../../../../contexts/ContractUIStorageProvider';
import {
  createExportedEvmRecord,
  toExportFile,
} from '../../../../storage/__tests__/importFixtures';
import { contractUIStorage } from '../../../../storage/ContractUIStorage';
import ContractUIImportDialog from '../ContractUIImportDialog';

afterEach(() => {
  vi.restoreAllMocks();
});

it.each(['Cancel', 'Trust and import'])(
  'waits for the relayer review before importing (%s)',
  async (action) => {
    const save = vi.spyOn(contractUIStorage, 'bulkAdd').mockResolvedValue(['id']);
    const onOpenChange = vi.fn();
    render(<ContractUIImportDialog open onOpenChange={onOpenChange} />, {
      wrapper: ContractUIStorageProvider,
    });
    const json = toExportFile(
      createExportedEvmRecord({
        executionConfig: { method: 'relayer', serviceUrl: 'https://relayer.example:8443/api' },
      })
    );
    const file = { name: 'contract.json', size: json.length, text: async () => json };
    fireEvent.change(screen.getByLabelText('Select file'), { target: { files: [file] } });

    expect(await screen.findByText('https://relayer.example:8443')).toBeInTheDocument();
    expect(screen.getByText(/sends your API key/)).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: action }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(save).toHaveBeenCalledTimes(action === 'Cancel' ? 0 : 1);
  }
);
