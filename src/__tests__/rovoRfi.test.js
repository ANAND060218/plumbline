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

import api from '@forge/api';
import { getRfiRecord, listCitations, listClockEvents } from '../services/rfiStore';
import { draftRfiAnswer } from '../rovo-rfi';

describe('draftRfiAnswer', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    api.asUser.mockReturnValue({
      requestJira: jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          fields: {
            summary: 'RFI-7: slab detail',
            project: { key: 'ENG' },
            status: { name: 'Open' },
          },
        }),
      }),
    });
    listCitations.mockResolvedValue([]);
    listClockEvents.mockResolvedValue([]);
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
});
