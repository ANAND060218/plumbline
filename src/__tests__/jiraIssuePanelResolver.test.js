jest.mock('@forge/resolver', () => jest.fn().mockImplementation(() => {
  const handlers = {};
  return {
    define: (name, handler) => {
      handlers[name] = handler;
    },
    getDefinitions: () => handlers,
  };
}));

jest.mock('../services/rfiStore', () => ({
  ensureRfiSchema: jest.fn(),
  getRfiRecord: jest.fn(),
  listClockEvents: jest.fn(),
  saveClockEvent: jest.fn(),
  saveRfiAnalysis: jest.fn(),
}));

jest.mock('../services/rfiAnalysisQueue', () => ({
  enqueueIssueAnalysis: jest.fn(),
}));

jest.mock('../services/jiraIssue', () => ({
  readJiraIssue: jest.fn(),
}));

jest.mock('../services/rfiAnalysisEngine', () => ({
  isRfiIssue: jest.fn(),
}));

jest.mock('../services/rfiProperty', () => ({
  getRfiProperty: jest.fn(),
  syncRfiProperty: jest.fn(),
}));

import {
  getRfiRecord,
  listClockEvents,
  saveRfiAnalysis,
} from '../services/rfiStore';
import { enqueueIssueAnalysis } from '../services/rfiAnalysisQueue';
import { readJiraIssue } from '../services/jiraIssue';
import { isRfiIssue } from '../services/rfiAnalysisEngine';
import { syncRfiProperty } from '../services/rfiProperty';
import { handler } from '../resolvers/jira-issue-panel';

describe('Jira issue panel resolver identity', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    readJiraIssue.mockResolvedValue({ fields: { summary: '[RFI-7] Slab detail' } });
    isRfiIssue.mockReturnValue(true);
    enqueueIssueAnalysis.mockResolvedValue({ queued: true });
    getRfiRecord.mockResolvedValue({
      status: 'awaiting_clarification',
      analysis: { clarifications: [] },
    });
    listClockEvents.mockResolvedValue([]);
    saveRfiAnalysis.mockResolvedValue(undefined);
    syncRfiProperty.mockResolvedValue({});
  });

  it('passes resolver context.accountId into the analysis queue', async () => {
    await handler.enqueueRfiAnalysis({
      context: {
        accountId: 'account-123',
        extension: { issue: { key: 'CLSD-17' } },
      },
    });

    expect(readJiraIssue).toHaveBeenCalledWith(
      'CLSD-17',
      ['summary', 'description', 'issuetype', 'project', 'labels'],
      'account-123',
    );
    expect(enqueueIssueAnalysis).toHaveBeenCalledWith(
      'CLSD-17',
      { force: true, userId: 'account-123' },
    );
  });

  it('uses resolver context.accountId when submitting a clarification', async () => {
    await handler.submitRfiClarification({
      context: {
        accountId: 'account-123',
        extension: { issue: { key: 'CLSD-17' } },
      },
      payload: { clarification: 'Level 3 Server Room, Grid B4' },
    });

    expect(syncRfiProperty).toHaveBeenCalledWith('CLSD-17', 'account-123');
    expect(enqueueIssueAnalysis).toHaveBeenCalledWith(
      'CLSD-17',
      { force: true, userId: 'account-123' },
    );
  });
});
