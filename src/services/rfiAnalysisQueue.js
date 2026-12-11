import { Queue } from '@forge/events';
import { ensureRfiSchema, getRfiRecord } from './rfiStore';
import { isRfiIssue } from './rfiAnalysisEngine';

const analysisQueue = new Queue({ key: 'rfi-analysis-queue' });
const COMPLETED_STATUSES = new Set([
  'awaiting_clarification',
  'evidence_pending',
  'awaiting_review',
  'approved',
  'replied',
  'ignored',
]);
const FINAL_STATUSES = new Set(['awaiting_review', 'approved', 'replied']);

export async function enqueueIssueAnalysis(issueKey, { force = false, userId } = {}) {
  if (typeof issueKey !== 'string' || !issueKey.trim()) {
    throw new Error('A Jira issue key is required to queue RFI analysis.');
  }
  if (typeof userId !== 'string' || !userId.trim()) {
    throw new Error('A signed-in Jira user is required to queue RFI analysis.');
  }

  await ensureRfiSchema();
  const existing = await getRfiRecord(issueKey);
  if (existing && (FINAL_STATUSES.has(existing.status) || (!force && COMPLETED_STATUSES.has(existing.status)))) {
    return { queued: false, issueKey, status: existing.status };
  }

  const { jobId } = await analysisQueue.push({
    body: { issueKey, force, userId },
    concurrency: { key: `rfi-analysis-${issueKey}`, limit: 1 },
  });

  return { queued: true, issueKey, jobId };
}

export async function enqueueCreatedIssue(event) {
  if (event?.selfGenerated === true) {
    return { queued: false, reason: 'self-generated' };
  }

  const issue = event?.issue;
  const labels = issue?.fields?.labels ?? issue?.labels ?? [];
  if (labels.includes('plumbline-sample')) {
    return { queued: false, reason: 'sample-data' };
  }
  if (!isRfiIssue(issue)) {
    return { queued: false, reason: 'not-an-rfi' };
  }

  const userId = event?.user?.accountId ?? issue?.fields?.reporter?.accountId;
  return enqueueIssueAnalysis(issue.key, { userId });
}
