jest.mock('../services/rfiStore', () => ({
  deleteRfiCitations: jest.fn(),
  ensureRfiSchema: jest.fn(),
  getRfiRecord: jest.fn(),
  listClockEvents: jest.fn(),
  saveClockEvent: jest.fn(),
  saveRfiAnalysis: jest.fn(),
  saveVerifiedCitation: jest.fn(),
}));

jest.mock('../services/rfiAnalysisEngine', () => ({
  analyzeRfiQuestion: jest.fn(),
  isRfiIssue: jest.fn(),
}));

jest.mock('../services/rfiEvidence', () => ({
  retrieveRfiEvidence: jest.fn(),
}));

jest.mock('../services/adfText', () => ({
  toPlainText: jest.fn(() => 'Question text'),
}));

jest.mock('../services/jiraIssue', () => ({
  readJiraIssue: jest.fn(),
}));

jest.mock('../services/rfiProperty', () => ({
  syncRfiProperty: jest.fn(),
}));

import { getRfiRecord, listClockEvents, saveRfiAnalysis } from '../services/rfiStore';
import { analyzeRfiQuestion, isRfiIssue } from '../services/rfiAnalysisEngine';
import { retrieveRfiEvidence } from '../services/rfiEvidence';
import { readJiraIssue } from '../services/jiraIssue';
import { syncRfiProperty } from '../services/rfiProperty';
import { handleRfiAnalysis } from '../services/rfiAnalysisConsumer';

describe('handleRfiAnalysis', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getRfiRecord.mockResolvedValue(null);
    listClockEvents.mockResolvedValue([]);
    readJiraIssue.mockResolvedValue({
      fields: {
        summary: '[RFI-7] Slab discrepancy',
        description: null,
        project: { key: 'CLSD' },
      },
    });
    isRfiIssue.mockReturnValue(true);
    analyzeRfiQuestion.mockReturnValue({
      status: 'awaiting_clarification',
      questionText: 'Question text',
      missingInformation: ['Exact Grid/Zone location'],
    });
    syncRfiProperty.mockResolvedValue({});
  });

  it('uses the queued user identity when the Forge event has no principal', async () => {
    const result = await handleRfiAnalysis(
      { body: { issueKey: 'CLSD-17', userId: 'account-123' } },
      {},
    );

    expect(result.status).toBe('awaiting_clarification');
    expect(readJiraIssue).toHaveBeenCalledWith(
      'CLSD-17',
      ['summary', 'description', 'issuetype', 'project', 'labels'],
      'account-123',
    );
    expect(syncRfiProperty).toHaveBeenCalledWith('CLSD-17', 'account-123');
  });

  it('refuses to process without a user identity instead of falling back to app access', async () => {
    await expect(handleRfiAnalysis({ body: { issueKey: 'CLSD-17' } }, {}))
      .rejects.toThrow('has no user identity');
    expect(readJiraIssue).not.toHaveBeenCalled();
  });

  it('clears stale pending notes when verified evidence is ready for review', async () => {
    getRfiRecord.mockResolvedValue({
      status: 'evidence_pending',
      analysis: {
        status: 'evidence_pending',
        note: 'No answer has been drafted; source evidence must be retrieved first.',
      },
    });
    analyzeRfiQuestion.mockReturnValue({
      status: 'evidence_pending',
      questionText: 'Question text',
      missingInformation: [],
    });
    retrieveRfiEvidence.mockResolvedValue({
      status: 'awaiting_review',
      analysis: {
        draft: '250 mm [CLSD-16].',
        evidenceComplete: true,
        governingSource: 'CO-04',
      },
      citations: [],
    });

    await handleRfiAnalysis(
      { body: { issueKey: 'CLSD-17', userId: 'account-123', force: true } },
      {},
    );

    expect(saveRfiAnalysis).toHaveBeenLastCalledWith(expect.objectContaining({
      issueKey: 'CLSD-17',
      status: 'awaiting_review',
      analysis: expect.objectContaining({
        status: 'awaiting_review',
        note: null,
        draft: '250 mm [CLSD-16].',
      }),
    }));
  });
});
