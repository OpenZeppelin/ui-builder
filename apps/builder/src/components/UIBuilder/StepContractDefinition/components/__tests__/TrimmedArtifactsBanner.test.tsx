import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { TrimmedArtifactsBanner } from '../TrimmedArtifactsBanner';

describe('TrimmedArtifactsBanner', () => {
  it('explains trimmed artifacts by default', () => {
    render(<TrimmedArtifactsBanner adapterName="midnight" onViewSavedFunction={() => {}} />);

    expect(screen.getByText('Artifacts Optimized for Current Function')).toBeTruthy();
    expect(screen.getByRole('button', { name: /View Saved Function/ })).toBeTruthy();
  });

  it('asks for the artifacts ZIP when the configuration was imported', () => {
    render(<TrimmedArtifactsBanner adapterName="midnight" reason="imported" />);

    expect(screen.getByText('Contract Artifacts Required')).toBeTruthy();
    expect(
      screen.getByText(/Contract artifacts, including the Private State ID, are not included/)
    ).toBeTruthy();
    expect(
      screen.getByText(
        /Re-upload the original midnight artifacts ZIP file and re-enter the Private State ID/
      )
    ).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
