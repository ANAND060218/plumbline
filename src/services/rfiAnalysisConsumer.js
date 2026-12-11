import {
  deleteRfiCitations,
  ensureRfiSchema,
  getRfiRecord,
  listClockEvents,
  saveClockEvent,
  saveRfiAnalysis,
  saveVerifiedCitation,
} from './rfiStore';
import { analyzeRfiQuestion, isRfiIssue } from './rfiAnalysisEngine';
import { retrieveRfiEvidence } from './rfiEvidence';
import { toPlainText } from './adfText';
import { readJiraIssue } from './jiraIssue';
import { syncRfiProperty } from './rfiProperty';

const COMPLETED_STATUSES = new Set([
  'awaiting_clarification',
  'evidence_pending',
  'awaiting_review',
  'approved',
  'replied',
  'ignored',
]);
const FINAL_STATUSES = new Set(['awaiting_review', 'approved', 'replied']);

const EMPTY_EVIDENCE = {
  draft: null,
  evidenceComplete: false,
  verifiedCitations: [],
  governingSource: null,
  precedenceReason: null,
  overriddenSources: [],
};

async function updateClockForClarification(issueKey, shouldPause) {
  const events = await listClockEvents(issueKey);
  const lastEvent = events[events.length - 1];
  if (!lastEvent) {
    return;
  }

  if (shouldPause && ['started', 'resumed'].includes(lastEvent.type)) {
    await saveClockEvent({
      issueKey,
      type: 'paused_for_clarification',
      details: { reason: 'RFI is waiting for required location or drawing details.' },
    });
  } else if (!shouldPause && lastEvent.type === 'paused_for_clarification') {
    await saveClockEvent({
      issueKey,
      type: 'resumed',
      details: { reason: 'Clarification was submitted by the current user.' },
    });
  }
}

export async function handleRfiAnalysis(event, context) {
  const issueKey = event?.body?.issueKey;
  if (typeof issueKey !== 'string' || !issueKey.trim()) {
    throw new Error('RFI analysis event is missing its Jira issue key.');
  }
  const userId = event?.body?.userId ?? context?.principal?.accountId;
  if (typeof userId !== 'string' || !userId.trim()) {
    throw new Error(`RFI analysis for ${issueKey} has no user identity; refusing to read as the app.`);
  }

  await ensureRfiSchema();
  const existing = await getRfiRecord(issueKey);
  const force = event?.body?.force === true;
  if (existing && (FINAL_STATUSES.has(existing.status) || (!force && COMPLETED_STATUSES.has(existing.status)))) {
    return { issueKey, status: existing.status, skipped: true };
  }

  const jobId = event.jobId ?? null;
  try {
    const issue = await readJiraIssue(issueKey, ['summary', 'description', 'issuetype', 'project', 'labels'], userId);
    if (!isRfiIssue(issue)) {
      return { issueKey, status: 'ignored' };
    }

    await saveRfiAnalysis({
      issueKey,
      status: 'analyzing',
      analysis: { ...(existing?.analysis ?? {}), jobId, startedAt: new Date().toISOString() },
    });
    await syncRfiProperty(issueKey, userId);
    const clarifications = existing?.analysis?.clarifications ?? [];
    const clarificationText = clarifications.map((item) => item.text).filter(Boolean).join('\n');
    const analysis = analyzeRfiQuestion({
      summary: issue.fields?.summary ?? '',
      description: [
        toPlainText(issue.fields?.description),
        clarificationText,
      ].filter(Boolean).join('\n'),
    });
    if (analysis.status === 'awaiting_clarification') {
      await deleteRfiCitations(issueKey);
      await updateClockForClarification(issueKey, true);
      const mergedAnalysis = {
        ...(existing?.analysis ?? {}),
        ...analysis,
        ...EMPTY_EVIDENCE,
        jobId,
      };
      await saveRfiAnalysis({ issueKey, status: analysis.status, analysis: mergedAnalysis });
      await syncRfiProperty(issueKey, userId);
      return { issueKey, status: analysis.status, missingInformation: analysis.missingInformation };
    }

    const evidence = await retrieveRfiEvidence({
      questionText: analysis.questionText,
      projectKey: issue.fields?.project?.key,
      projectName: issue.fields?.project?.name,
      existingAnalysis: existing?.analysis ?? {},
      userId,
    });
    await deleteRfiCitations(issueKey);
    for (const citation of evidence.citations) {
      await saveVerifiedCitation({ issueKey, citation, verified: true });
    }
    const mergedAnalysis = {
      ...(existing?.analysis ?? {}),
      ...analysis,
      ...evidence.analysis,
      ...(evidence.analysis.evidenceComplete ? {} : EMPTY_EVIDENCE),
      status: evidence.status,
      note: evidence.analysis.note ?? null,
      jobId,
    };
    await saveRfiAnalysis({ issueKey, status: evidence.status, analysis: mergedAnalysis });
    await syncRfiProperty(issueKey, userId);
    return { issueKey, status: evidence.status, evidenceComplete: evidence.analysis.evidenceComplete };
  } catch (error) {
    await saveRfiAnalysis({
      issueKey,
      status: 'analysis_failed',
      analysis: { ...(existing?.analysis ?? {}), jobId, error: error.message },
    });
    await syncRfiProperty(issueKey, userId);
    throw error;
  }
}
