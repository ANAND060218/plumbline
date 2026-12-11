import api, { route } from '@forge/api';
import {
  ensureRfiSchema,
  getRfiRecord,
  listCitations,
  listClockEvents,
  listRfiRecords,
} from './services/rfiStore';
import { summarizeContractClock } from './services/contractClock';

const MAX_RESULTS = 10;

async function getVisibleIssue(issueKey) {
  const response = await api.asUser().requestJira(
    route`/rest/api/3/issue/${issueKey}?fields=summary,project,status,assignee`,
  );
  if (response.status === 403 || response.status === 404) {
    return null;
  }
  if (!response.ok) {
    const details = await response.text();
    throw new Error(`Reading Jira issue ${issueKey} failed with HTTP ${response.status}${details ? `: ${details}` : '.'}`);
  }
  return response.json();
}

function formatRecord(record, issue) {
  return {
    issueKey: record.issue_key,
    summary: issue.fields?.summary ?? '',
    projectKey: issue.fields?.project?.key ?? null,
    jiraStatus: issue.fields?.status?.name ?? null,
    assignee: issue.fields?.assignee?.displayName ?? null,
    analysisStatus: record.status,
    discipline: record.analysis?.discipline ?? null,
    urgency: record.analysis?.urgency ?? null,
    missingInformation: record.analysis?.missingInformation ?? [],
    updatedAt: record.updated_at,
  };
}

async function getVisibleRfiContext(issueKey) {
  if (typeof issueKey !== 'string' || !/^[A-Z][A-Z0-9_]{1,14}-\d+$/i.test(issueKey)) {
    throw new Error('Provide a valid Jira issue key, such as RFI-7.');
  }

  await ensureRfiSchema();
  const issue = await getVisibleIssue(issueKey);
  if (!issue) {
    throw new Error(`You cannot access Jira issue ${issueKey}; no RFI data was returned.`);
  }

  const [record, citations, clockEvents] = await Promise.all([
    getRfiRecord(issueKey),
    listCitations(issueKey),
    listClockEvents(issueKey),
  ]);
  return {
    issue: {
      issueKey,
      summary: issue.fields?.summary ?? '',
      projectKey: issue.fields?.project?.key ?? null,
      status: issue.fields?.status?.name ?? null,
      assignee: issue.fields?.assignee?.displayName ?? null,
    },
    record,
    citations,
    clockEvents,
  };
}

export async function searchRfis(payload = {}) {
  const { status, discipline } = payload;
  if (status !== undefined && typeof status !== 'string') {
    throw new Error('The status filter must be a string.');
  }
  if (discipline !== undefined && typeof discipline !== 'string') {
    throw new Error('The discipline filter must be a string.');
  }

  await ensureRfiSchema();
  const records = await listRfiRecords(25);
  const candidates = records.filter((record) =>
    (!status || record.status.toLowerCase().includes(status.toLowerCase()))
    && (!discipline || record.analysis?.discipline?.toLowerCase().includes(discipline.toLowerCase())),
  ).slice(0, MAX_RESULTS);
  const visible = await Promise.all(candidates.map(async (record) => {
    const issue = await getVisibleIssue(record.issue_key);
    return issue ? formatRecord(record, issue) : null;
  }));
  const items = visible.filter(Boolean);
  const inaccessibleCount = candidates.length - items.length;

  return {
    items,
    inaccessibleCount,
    ...(inaccessibleCount > 0
      ? { note: 'Some stored records were omitted because the current user cannot access those Jira issues.' }
      : {}),
  };
}

export async function getRfiContext(payload = {}) {
  return getVisibleRfiContext(payload.issueKey);
}

export async function draftRfiAnswer(payload = {}) {
  const context = await getVisibleRfiContext(payload.issueKey);
  const analysis = context.record?.analysis;
  if (
    context.record?.status !== 'awaiting_review'
    || analysis?.evidenceComplete !== true
    || typeof analysis?.draft !== 'string'
    || analysis.draft.length === 0
  ) {
    return {
      issueKey: context.issue.issueKey,
      ready: false,
      status: context.record?.status ?? 'not_analyzed',
      missingInformation: analysis?.missingInformation ?? [],
      note: 'No verified draft is available. Plumbline will not invent or publish an answer without evidence and reviewer approval.',
    };
  }

  return {
    issueKey: context.issue.issueKey,
    ready: true,
    draft: analysis.draft,
    citations: analysis.verifiedCitations?.length
      ? analysis.verifiedCitations
      : context.citations.filter((citation) => citation.verified),
    status: context.record.status,
  };
}

export async function rfiLogStatus() {
  await ensureRfiSchema();
  const records = await listRfiRecords(MAX_RESULTS);
  const visibleRecords = await Promise.all(records.map(async (record) => {
    const issue = await getVisibleIssue(record.issue_key);
    return issue ? { record, issue } : null;
  }));
  const visible = visibleRecords.filter(Boolean);
  const statusCounts = {};
  let overdueCount = 0;

  for (const { record } of visible) {
    statusCounts[record.status] = (statusCounts[record.status] ?? 0) + 1;
    const events = await listClockEvents(record.issue_key);
    const start = events.find((event) => event.type === 'started');
    if (start?.details?.responseDays) {
      const clock = summarizeContractClock({
        events: events.map(({ type, at }) => ({ type, at })),
        responseDays: start.details.responseDays,
        holidays: start.details.holidays ?? [],
      });
      if (clock.overdue) {
        overdueCount += 1;
      }
    }
  }

  return {
    recordsConsidered: visible.length,
    statusCounts,
    overdueCount,
    inaccessibleCount: records.length - visible.length,
    note: `Counts cover the ${MAX_RESULTS} most recently updated stored RFI records and only issues visible to the current user.`,
  };
}
