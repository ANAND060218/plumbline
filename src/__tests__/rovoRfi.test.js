jest.mock('@forge/api', () => ({
  __esModule: true,
  default: { asUser: jest.fn() },
  route: (strings, ...values) => strings.reduce(
    (result, part, index) => `${result}${part}${values[index] ?? ''}`,
    '',
  ),
}));

jest.mock('../services/rfiStore', () => ({
  ensureRfiSchema: jest.fn(),
  getRfiRecord: jest.fn(),
  listCitations: jest.fn(),
  listClockEvents: jest.fn(),
  listRfiRecords: jest.fn(),
}));

jest.mock('../services/rfiProperty', () => ({
  getRfiProperty: jest.fn(),
}));

import api from '@forge/api';
import { getRfiRecord, listCitations, listClockEvents, listRfiRecords } from '../services/rfiStore';
import { getRfiProperty } from '../services/rfiProperty';
import { draftRfiAnswer, getRfiContext, searchRfis } from '../rovo-rfi';

describe('draftRfiAnswer', () => {
  const requestJira = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    api.asUser.mockReturnValue({ requestJira });
    requestJira.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        fields: {
          summary: 'RFI-7: slab detail',
          project: { key: 'ENG' },
          status: { name: 'Open' },
        },
      }),
    });
    getRfiProperty.mockResolvedValue(null);
    listCitations.mockResolvedValue([]);
    listClockEvents.mockResolvedValue([]);
    listRfiRecords.mockResolvedValue([]);
  });

  it('does not expose a stale draft when analysis is not awaiting review', async () => {
    getRfiRecord.mockResolvedValue({
      issue_key: 'ENG-42',
      status: 'evidence_pending',
      analysis: { draft: 'stale answer', evidenceComplete: false },
    });

    const result = await draftRfiAnswer({ issueKey: 'ENG-42' });

    expect(result).toMatchObject({ ready: false, status: 'evidence_pending' });
    expect(result).not.toHaveProperty('draft');
  });

  it('returns a draft only after evidence verification is complete', async () => {
    getRfiRecord.mockResolvedValue({
      issue_key: 'ENG-42',
      status: 'awaiting_review',
      analysis: {
        draft: 'Verified draft [SPEC-03-30-00].',
        evidenceComplete: true,
        verifiedCitations: [{ marker: 'SPEC-03-30-00', sourceType: 'confluence', versionNumber: 4 }],
      },
    });

    const result = await draftRfiAnswer({ issueKey: 'ENG-42' });

    expect(result).toMatchObject({
      ready: true,
      draft: 'Verified draft [SPEC-03-30-00].',
      citations: [{ marker: 'SPEC-03-30-00', versionNumber: 4 }],
    });
  });

  it('uses the Jira property before the installation-scoped SQL fallback', async () => {
    const property = {
      schemaVersion: 1,
      issueKey: 'ENG-42',
      status: 'awaiting_clarification',
      analysis: { missingInformation: ['Exact Grid/Zone location'] },
      citations: [{ pageId: 'page-1', verified: true }],
      clockEvents: [{ type: 'started', at: '2026-12-11 12:00:00', details: { responseDays: 5 } }],
      updatedAt: '2026-12-11 12:00:00',
    };
    getRfiProperty.mockResolvedValue(property);

    const result = await getRfiContext({ issueKey: 'ENG-42' });

    expect(result.record).toMatchObject({
      status: 'awaiting_clarification',
      analysis: property.analysis,
    });
    expect(result.citations).toEqual(property.citations);
    expect(result.clockEvents).toEqual(property.clockEvents);
    expect(getRfiRecord).not.toHaveBeenCalled();
  });

  it('reports an explicit state when neither the property nor SQL has analysis', async () => {
    getRfiRecord.mockResolvedValue(null);
    listCitations.mockResolvedValue([]);
    listClockEvents.mockResolvedValue([]);

    const result = await getRfiContext({ issueKey: 'ENG-42' });

    expect(result).toMatchObject({
      analysisState: 'not_analyzed',
      note: 'Not yet analyzed — run Analyze RFI.',
      record: null,
    });
  });

  it('discovers Jira-property-backed RFIs when this installation has no SQL rows', async () => {
    const jiraIssue = {
      key: 'ENG-42',
      fields: {
        summary: 'RFI-7: slab detail',
        project: { key: 'ENG' },
        status: { name: 'Open' },
        assignee: { displayName: 'Anand' },
      },
    };
    const property = {
      schemaVersion: 1,
      issueKey: 'ENG-42',
      status: 'awaiting_clarification',
      analysis: { discipline: 'structural', missingInformation: ['Exact Grid/Zone location'] },
      citations: [],
      clockEvents: [],
      updatedAt: '2026-12-11 12:00:00',
    };
    requestJira.mockImplementation(async (url) => ({
      ok: true,
      status: 200,
      json: async () => (url.includes('/search/jql?') ? { issues: [jiraIssue] } : jiraIssue),
    }));
    getRfiProperty.mockResolvedValue(property);

    const result = await searchRfis({ discipline: 'structural' });

    expect(result.items).toEqual([
      expect.objectContaining({
        issueKey: 'ENG-42',
        analysisStatus: 'awaiting_clarification',
        discipline: 'structural',
      }),
    ]);
  });
});
