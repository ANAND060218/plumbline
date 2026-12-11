jest.mock('@forge/api', () => ({
  __esModule: true,
  default: { asUser: jest.fn() },
  route: (strings, ...values) => strings.reduce(
    (result, part, index) => `${result}${part}${values[index] ?? ''}`,
    '',
  ),
}));

jest.mock('../services/rfiStore', () => ({
  getRfiRecord: jest.fn(),
  listCitations: jest.fn(),
  listClockEvents: jest.fn(),
}));

import api from '@forge/api';
import { getRfiRecord, listCitations, listClockEvents } from '../services/rfiStore';
import { getRfiProperty, syncRfiProperty } from '../services/rfiProperty';

describe('RFI Jira issue property', () => {
  const requestJira = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    api.asUser.mockReturnValue({ requestJira });
    getRfiRecord.mockResolvedValue({
      issue_key: 'ENG-42',
      status: 'awaiting_clarification',
      analysis: { missingInformation: ['Exact Grid/Zone location'] },
      updated_at: '2026-12-11 12:00:00',
    });
    listCitations.mockResolvedValue([]);
    listClockEvents.mockResolvedValue([
      { type: 'started', at: '2026-12-11 12:00:00', details: { responseDays: 5 } },
    ]);
  });

  it('reads and validates the versioned Jira issue-property snapshot', async () => {
    const snapshot = {
      schemaVersion: 1,
      issueKey: 'ENG-42',
      status: 'awaiting_clarification',
      analysis: { missingInformation: ['Exact Grid/Zone location'] },
      citations: [],
      clockEvents: [],
      updatedAt: '2026-12-11 12:00:00',
    };
    requestJira.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ key: 'plumbline-analysis', value: snapshot }),
    });

    await expect(getRfiProperty('ENG-42')).resolves.toEqual(snapshot);
  });

  it('reads snapshots written with the previous extra value envelope', async () => {
    const snapshot = {
      schemaVersion: 1,
      issueKey: 'ENG-42',
      status: 'awaiting_clarification',
      analysis: { missingInformation: ['Exact Grid/Zone location'] },
      citations: [],
      clockEvents: [],
      updatedAt: '2026-12-11 12:00:00',
    };
    requestJira.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ key: 'plumbline-analysis', value: { value: snapshot } }),
    });

    await expect(getRfiProperty('ENG-42')).resolves.toEqual(snapshot);
  });

  it('normalizes stale pending status and notes on completed snapshots', async () => {
    const snapshot = {
      schemaVersion: 1,
      issueKey: 'ENG-42',
      status: 'awaiting_review',
      analysis: {
        status: 'evidence_pending',
        evidenceComplete: true,
        note: 'No answer has been drafted.',
      },
      citations: [],
      clockEvents: [],
      updatedAt: '2026-12-11 12:00:00',
    };
    requestJira.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ key: 'plumbline-analysis', value: snapshot }),
    });

    await expect(getRfiProperty('ENG-42')).resolves.toMatchObject({
      status: 'awaiting_review',
      analysis: {
        status: 'awaiting_review',
        evidenceComplete: true,
        note: null,
      },
    });
  });

  it('returns null when the issue has no Plumbline property', async () => {
    requestJira.mockResolvedValue({ ok: false, status: 404 });

    await expect(getRfiProperty('ENG-42')).resolves.toBeNull();
  });

  it('mirrors analysis, citations, and clock events within Jira property size limits', async () => {
    requestJira.mockResolvedValue({ ok: true, status: 200 });

    const result = await syncRfiProperty('ENG-42');

    expect(result).toMatchObject({
      schemaVersion: 1,
      issueKey: 'ENG-42',
      status: 'awaiting_clarification',
      citations: [],
      clockEvents: [{ type: 'started' }],
    });
    expect(requestJira).toHaveBeenCalledWith(
      '/rest/api/3/issue/ENG-42/properties/plumbline-analysis',
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify(result),
      }),
    );
  });

  it('rejects snapshots larger than Jira allows without making a request', async () => {
    getRfiRecord.mockResolvedValue({
      issue_key: 'ENG-42',
      status: 'awaiting_review',
      analysis: { draft: 'x'.repeat(33000) },
      updated_at: '2026-12-11 12:00:00',
    });

    await expect(syncRfiProperty('ENG-42')).rejects.toThrow('32,768-byte issue-property limit');
    expect(requestJira).not.toHaveBeenCalled();
  });
});
