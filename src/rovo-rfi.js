import api, { route } from '@forge/api';
import {
  ensureRfiSchema,
  getRfiRecord,
  listCitations,
  listClockEvents,
  listRfiRecords,
} from './services/rfiStore';
import { summarizeContractClock } from './services/contractClock';
import { getRfiProperty } from './services/rfiProperty';

const MAX_RESULTS = 10;
const MAX_SEARCH_CANDIDATES = 25;

async function searchRfiIssueCandidates() {
  const jql = 'summary ~ "RFI" OR labels in ("rfi", "plumbline-rfi", "plumbline-sample") ORDER BY updated DESC';
  const response = await api.asUser().requestJira(
    route`/rest/api/3/search/jql?jql=${jql}&maxResults=${MAX_SEARCH_CANDIDATES}&fields=summary,project,status,assignee`,
  );
  if (!response.ok) {
    const details = await response.text();
    throw new Error(`Searching Jira RFI issues failed with HTTP ${response.status}${details ? `: ${details}` : '.'}`);
  }
  const result = await response.json();
  if (!Array.isArray(result.issues)) {
    throw new Error('Searching Jira RFI issues returned an unexpected response.');
  }
  return result.issues;
}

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

async function findVisibleRfiRecords() {
  const storedRecords = await listRfiRecords(25);
  const storedByKey = new Map(storedRecords.map((record) => [record.issue_key, record]));
  const issueByKey = new Map();
  const storedIssues = await Promise.all(storedRecords.map(async (record) => ({
    issueKey: record.issue_key,
    issue: await getVisibleIssue(record.issue_key),
  })));
  for (const { issueKey, issue } of storedIssues) {
    if (issue) {
      issueByKey.set(issueKey, issue);
    }
  }
  for (const issue of await searchRfiIssueCandidates()) {
    if (issue?.key && issue.fields) {
      issueByKey.set(issue.key, issue);
    }
  }

  const entries = await Promise.all([...issueByKey.entries()].map(async ([issueKey, issue]) => {
    const property = await getRfiProperty(issueKey);
    const record = property
      ? {
          issue_key: issueKey,
          status: property.status,
          analysis: property.analysis,
          updated_at: property.updatedAt,
        }
      : storedByKey.get(issueKey) ?? await getRfiRecord(issueKey);
    return record ? { record, issue, clockEvents: property?.clockEvents ?? await listClockEvents(issueKey) } : null;
  }));
  const visible = entries.filter(Boolean);
  const visibleStoredCount = storedRecords.filter((record) => issueByKey.has(record.issue_key)).length;
  return {
    entries: visible,
    inaccessibleCount: storedRecords.length - visibleStoredCount,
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

  const property = await getRfiProperty(issueKey);
  const [record, citations, clockEvents] = property
    ? [
        {
          issue_key: issueKey,
          status: property.status,
          analysis: property.analysis,
          updated_at: property.updatedAt,
        },
        property.citations ?? [],
        property.clockEvents ?? [],
      ]
    : await Promise.all([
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
    analysisState: record?.status ?? 'not_analyzed',
    note: record ? null : 'Not yet analyzed — run Analyze RFI.',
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
  const { entries, inaccessibleCount } = await findVisibleRfiRecords();
  const items = entries.filter(({ record }) =>
    (!status || record.status.toLowerCase().includes(status.toLowerCase()))
    && (!discipline || record.analysis?.discipline?.toLowerCase().includes(discipline.toLowerCase())),
  ).slice(0, MAX_RESULTS).map(({ record, issue }) => formatRecord(record, issue));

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
      note: context.note
        ?? 'No verified draft is available. Plumbline will not invent or publish an answer without evidence and reviewer approval.',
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
  const { entries, inaccessibleCount } = await findVisibleRfiRecords();
  const visible = entries.slice(0, MAX_RESULTS);
  const statusCounts = {};
  let overdueCount = 0;

  for (const { record, clockEvents: events } of visible) {
    statusCounts[record.status] = (statusCounts[record.status] ?? 0) + 1;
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
    inaccessibleCount,
    note: `Counts cover up to ${MAX_RESULTS} visible RFI records discovered from Jira and stored analysis.`,
  };
}
