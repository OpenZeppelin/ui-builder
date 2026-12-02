import { AlertCircle, ArrowRight } from 'lucide-react';

import { Alert, AlertDescription, AlertTitle, Button } from '@openzeppelin/ui-components';

interface TrimmedArtifactsBannerProps {
  /** The name of the adapter (e.g., "Midnight") */
  adapterName?: string;
  /** Callback to navigate back to the saved function */
  onViewSavedFunction?: () => void;
  /**
   * Why the original artifacts are needed:
   * - `trimmed`: they were optimized for the saved function (default)
   * - `imported`: imports never include them, so they must be uploaded to continue
   */
  reason?: 'trimmed' | 'imported';
}

/**
 * Banner asking the user to re-upload the original contract artifacts ZIP,
 * either because the saved artifacts were trimmed for one function or because
 * the configuration was imported without them.
 */
export function TrimmedArtifactsBanner({
  adapterName = 'Contract',
  onViewSavedFunction,
  reason = 'trimmed',
}: TrimmedArtifactsBannerProps) {
  const isImported = reason === 'imported';

  return (
    <Alert variant="default" className="border-amber-500/50 bg-amber-50 dark:bg-amber-950/20">
      <AlertCircle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
      <AlertTitle className="text-amber-900 dark:text-amber-100">
        {isImported ? 'Contract Artifacts Required' : 'Artifacts Optimized for Current Function'}
      </AlertTitle>
      <AlertDescription className="text-amber-800 dark:text-amber-200">
        {isImported ? (
          <>
            <p className="mb-2">
              Contract artifacts, including the Private State ID, are not included when
              configurations are imported.
            </p>
            <p className="text-sm">
              <strong>To continue:</strong> Re-upload the original {adapterName} artifacts ZIP file
              and re-enter the Private State ID below. Your saved function and form setup are kept
              and apply once the contract loads.
            </p>
          </>
        ) : (
          <>
            <p className="mb-2">
              This configuration was optimized for a specific function and contains only the
              necessary artifacts for that function.
            </p>
            <p className="text-sm mb-3">
              <strong>To switch to a different function:</strong> Re-upload the original{' '}
              {adapterName} artifacts ZIP file below. This will restore all functions and allow you
              to select a new one.
            </p>
          </>
        )}
        {onViewSavedFunction && (
          <Button
            onClick={onViewSavedFunction}
            variant="default"
            size="sm"
            className="bg-amber-600 hover:bg-amber-700 text-white dark:bg-amber-500 dark:hover:bg-amber-600"
          >
            View Saved Function
            <ArrowRight className="ml-2 h-4 w-4" />
          </Button>
        )}
      </AlertDescription>
    </Alert>
  );
}
