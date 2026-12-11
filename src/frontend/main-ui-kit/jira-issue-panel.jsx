import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  Heading,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  Textfield,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const App = () => {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [clarification, setClarification] = useState('');

  const refresh = async () => {
    setData(await invoke('getRfiPanelData'));
  };

  useEffect(() => {
    refresh().catch((loadError) => setError(loadError.message));
  }, []);

  const queueAnalysis = async () => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await invoke('enqueueRfiAnalysis');
      await refresh();
      setNotice(result.queued ? 'Analysis queued. Refresh this panel shortly for the result.' : `Analysis is already ${result.status}.`);
    } catch (actionError) {
      setError(actionError.message);
    } finally {
      setBusy(false);
    }
  };

  const submitClarification = async () => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await invoke('submitRfiClarification', { clarification });
      setClarification('');
      await refresh();
      setNotice(result.queued ? 'Clarification saved and evidence analysis queued.' : `Clarification saved; analysis is ${result.status}.`);
    } catch (actionError) {
      setError(actionError.message);
    } finally {
      setBusy(false);
    }
  };

  const analysis = data?.record?.analysis;
  const needsClarification = data?.record?.status === 'awaiting_clarification';

  return (
    <Stack space="space.200">
      <Heading size="medium">Plumbline RFI Desk</Heading>
      {data ? <Text>Issue {data.issueKey}</Text> : <Spinner size="small" />}
      {error ? <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage> : null}
      {notice ? <SectionMessage appearance="information"><Text>{notice}</Text></SectionMessage> : null}
      {data?.record ? (
        <SectionMessage appearance={needsClarification ? 'warning' : 'information'}>
          <Stack space="space.100">
            <Text>Status: {data.record.status}</Text>
            {analysis?.discipline ? <Text>Discipline: {analysis.discipline}</Text> : null}
            {analysis?.urgency ? <Text>Urgency: {analysis.urgency}</Text> : null}
            {analysis?.missingInformation?.length ? (
              <Text>Missing information: {analysis.missingInformation.join(', ')}</Text>
            ) : null}
            {analysis?.clarificationQuestion ? <Text>{analysis.clarificationQuestion}</Text> : null}
            {analysis?.note ? <Text>{analysis.note}</Text> : null}
            {analysis?.evidenceNote ? <Text>{analysis.evidenceNote}</Text> : null}
            {data.clockSummary ? (
              <Text>
                Contract clock: {data.clockSummary.status}; deadline {data.clockSummary.deadlineDate}
                {data.clockSummary.overdue ? ' (overdue)' : ''}
              </Text>
            ) : null}
            {analysis?.draft ? (
              <Stack space="space.100">
                <Text>Verified draft for human review:</Text>
                <Text>{analysis.draft}</Text>
                {analysis.verifiedCitations?.map((citation) => (
                  <Text key={citation.marker}>
                    Source: {citation.title} ({citation.sourceType === 'jira'
                      ? citation.issueKey
                      : `Confluence version ${citation.versionNumber}`})
                  </Text>
                ))}
              </Stack>
            ) : null}
          </Stack>
        </SectionMessage>
      ) : data ? (
        <Text>{data.note ?? 'Not yet analyzed — run Analyze RFI.'}</Text>
      ) : null}
      {needsClarification ? (
        <Stack space="space.100">
          <Textfield
            label="Clarification"
            value={clarification}
            onChange={(event) => setClarification(event.target.value)}
          />
          <Button
            appearance="primary"
            isDisabled={busy || !clarification.trim()}
            onClick={submitClarification}
          >
            {busy ? 'Submitting...' : 'Submit clarification'}
          </Button>
        </Stack>
      ) : null}
      <Button appearance="primary" isDisabled={busy || !data} onClick={queueAnalysis}>
        {busy ? 'Queueing...' : 'Analyze RFI'}
      </Button>
      <Button isDisabled={busy || !data} onClick={() => {
        setNotice('');
        refresh().catch((loadError) => setError(loadError.message));
      }}>
        Refresh
      </Button>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
