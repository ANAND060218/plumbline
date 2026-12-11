import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  Heading,
  SectionMessage,
  Spinner,
  Stack,
  Text,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const App = () => {
  const [status, setStatus] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const refreshStatus = async () => {
    const nextStatus = await invoke('getSampleProjectStatus');
    setStatus(nextStatus);
  };

  useEffect(() => {
    refreshStatus().catch((loadError) => setError(loadError.message));
  }, []);

  const runAction = async (actionName) => {
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const actionResult = await invoke(actionName);
      setResult(actionResult);
      await refreshStatus();
    } catch (actionError) {
      setError(actionError.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack space="space.200">
      <Heading size="large">Plumbline RFI Desk</Heading>
      <Text>
        Load original construction sample records into an accessible Jira project and Confluence space.
        The seeder only removes the Jira issues and page it recorded; it does not delete projects or spaces.
      </Text>
      {status ? (
        <Text>
          {status.loaded
            ? `Sample loaded: ${status.resourceCount} recorded Jira/Confluence resources.`
            : 'No sample project is currently loaded.'}
        </Text>
      ) : (
        <Spinner size="small" />
      )}
      {error ? <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage> : null}
      {result ? (
        <SectionMessage appearance="success">
          <Text>
            {result.testRfiKey
              ? `Created ${result.resourceCount} resources in ${result.projectName} (${result.projectKey}). Test RFI: ${result.testRfiKey}; approved change order: ${result.changeOrderKey}.`
              : `Removed ${result.removed} recorded sample resources.`}
          </Text>
        </SectionMessage>
      ) : null}
      <Button
        appearance="primary"
        isDisabled={busy || !status || status.loaded}
        onClick={() => runAction('loadSampleProject')}
      >
        {busy ? 'Working...' : 'Load Sample Project'}
      </Button>
      <Button
        appearance="danger"
        isDisabled={busy || !status || !status.loaded}
        onClick={() => runAction('removeSampleProject')}
      >
        Remove Sample
      </Button>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
