import Resolver from '@forge/resolver';
import { ensureRfiSchema, getRfiRecord, listClockEvents, saveClockEvent, saveRfiAnalysis } from '../services/rfiStore';
import { enqueueIssueAnalysis } from '../services/rfiAnalysisQueue';
import { readJiraIssue } from '../services/jiraIssue';
import { isRfiIssue } from '../services/rfiAnalysisEngine';
import { summarizeContractClock } from '../services/contractClock';
import { getRfiProperty, syncRfiProperty } from '../services/rfiProperty';

const resolver = new Resolver();

function getIssueKey(req) {
  const issueKey = req?.context?.extension?.issue?.key;
  if (typeof issueKey !== 'string' || !issueKey) {
    throw new Error('The Jira issue context is unavailable.');
  }
  return issueKey;
}

resolver.define('getRfiPanelData', async (req) => {
  const issueKey = getIssueKey(req);
  await ensureRfiSchema();
  const property = await getRfiProperty(issueKey);
  const [record, clockEvents] = property
    ? [
        {
          issue_key: issueKey,
          status: property.status,
          analysis: property.analysis,
          updated_at: property.updatedAt,
        },
        property.clockEvents ?? [],
      ]
    : await Promise.all([getRfiRecord(issueKey), listClockEvents(issueKey)]);
  const start = clockEvents.find((event) => event.type === 'started');
  const clockSummary = Number.isInteger(start?.details?.responseDays)
    ? summarizeContractClock({
        events: clockEvents.map(({ type, at }) => ({
          type,
          at: `${at.replace(' ', 'T')}Z`,
        })),
        responseDays: start.details.responseDays,
        holidays: start.details.holidays ?? [],
      })
    : null;
  return {
    issueKey,
    record,
    clockEvents,
    clockSummary,
    analysisState: record ? record.status : 'not_analyzed',
    note: record ? null : 'Not yet analyzed — run Analyze RFI.',
  };
});

resolver.define('enqueueRfiAnalysis', async (req) => {
  const issueKey = getIssueKey(req);
  const userId = req?.context?.accountId;
  if (!userId) {
    throw new Error('A signed-in Jira user is required to analyze this RFI.');
  }
  const issue = await readJiraIssue(issueKey, ['summary', 'description', 'issuetype', 'project', 'labels'], userId);
  if (!isRfiIssue(issue)) {
    throw new Error('This issue does not match the RFI issue type, label, or summary rules.');
  }
  return enqueueIssueAnalysis(issueKey, { force: true, userId });
});

resolver.define('submitRfiClarification', async (req) => {
  const issueKey = getIssueKey(req);
  const accountId = req?.context?.accountId;
  const text = req?.payload?.clarification;
  if (!accountId) {
    throw new Error('A signed-in user is required to submit an RFI clarification.');
  }
  if (typeof text !== 'string' || !text.trim() || text.trim().length > 2000) {
    throw new Error('Enter a clarification of 1 to 2000 characters.');
  }

  await ensureRfiSchema();
  const record = await getRfiRecord(issueKey);
  if (record?.status !== 'awaiting_clarification') {
    throw new Error('This RFI is not waiting for clarification.');
  }

  const clarification = {
    text: text.trim(),
    submittedAt: new Date().toISOString(),
    submittedBy: accountId,
  };
  await saveRfiAnalysis({
    issueKey,
    status: 'evidence_pending',
    analysis: {
      ...record.analysis,
      draft: null,
      evidenceComplete: false,
      verifiedCitations: [],
      governingSource: null,
      precedenceReason: null,
      overriddenSources: [],
      clarifications: [...(record.analysis.clarifications ?? []), clarification],
    },
  });

  const events = await listClockEvents(issueKey);
  if (events[events.length - 1]?.type === 'paused_for_clarification') {
    await saveClockEvent({
      issueKey,
      type: 'resumed',
      details: { reason: 'Clarification submitted by the current user.' },
    });
  }
  await syncRfiProperty(issueKey, accountId);
  return enqueueIssueAnalysis(issueKey, { force: true, userId: accountId });
});

export const handler = resolver.getDefinitions();
