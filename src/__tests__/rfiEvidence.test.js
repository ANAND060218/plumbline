jest.mock('@forge/api', () => ({
  __esModule: true,
  default: { asUser: jest.fn() },
  route: (strings, ...values) => strings.reduce(
    (result, part, index) => `${result}${part}${values[index] ?? ''}`,
    '',
  ),
}));

import api from '@forge/api';
import { retrieveRfiEvidence } from '../services/rfiEvidence';

const specPage = {
  id: 'page-1',
  title: 'Project Spec Book',
  version: { number: 4 },
  body: {
    atlas_doc_format: {
      value: JSON.stringify({
        type: 'doc',
        content: [
          {
            type: 'heading',
            content: [{ type: 'text', text: '03 30 00 — Cast-in-Place Concrete' }],
          },
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'Typical Level 3 floor slabs are 225 mm thick and use concrete with a specified compressive strength of 35 MPa.' }],
          },
        ],
      }),
    },
  },
};

function response(data) {
  return { ok: true, status: 200, json: async () => data };
}

describe('retrieveRfiEvidence', () => {
  const requestConfluence = jest.fn();
  const requestJira = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    api.asUser.mockReturnValue({ requestConfluence, requestJira });
    requestConfluence.mockResolvedValue(response(specPage));
  });

  it('pins the verified draft to the current Confluence page version', async () => {
    const result = await retrieveRfiEvidence({
      questionText: 'Drawing S-204 shows a 200 mm concrete slab at Grid B4, but the spec says 225 mm.',
      projectKey: 'ENG',
      existingAnalysis: { specPageId: 'page-1' },
    });

    expect(result.status).toBe('awaiting_review');
    expect(result.analysis).toMatchObject({
      evidenceComplete: true,
      specPageId: 'page-1',
      specPageTitle: 'Project Spec Book',
      specVersion: 4,
    });
    expect(result.analysis.draft).toContain('225 mm');
    expect(result.analysis.verifiedCitations[0]).toMatchObject({
      sourceType: 'confluence',
      pageId: 'page-1',
      versionNumber: 4,
    });
    expect(result.citations).toHaveLength(1);
  });

  it('uses an approved, location-matched change order ahead of the specification', async () => {
    requestJira.mockResolvedValue(response({
      fields: {
        summary: 'CO-04 Approved change: Grid B4 slab thickness',
        description: {
          type: 'doc',
          content: [{
            type: 'paragraph',
            content: [{
              type: 'text',
              text: 'APPROVED CHANGE ORDER CO-04. At Grid B4 only, supersede the 225 mm slab in Section 03 30 00 with a 250 mm slab.',
            }],
          }],
        },
        status: { statusCategory: { key: 'done' } },
      },
    }));

    const result = await retrieveRfiEvidence({
      questionText: 'Drawing S-204 shows a 200 mm concrete slab at Grid B4, but the spec says 225 mm.',
      projectKey: 'ENG',
      existingAnalysis: { specPageId: 'page-1', changeOrderKey: 'ENG-42' },
    });

    expect(result.status).toBe('awaiting_review');
    expect(result.analysis.governingSource).toContain('CO-04');
    expect(result.analysis.draft).toContain('250 mm');
    expect(result.analysis.verifiedCitations).toEqual(expect.arrayContaining([
      expect.objectContaining({ sourceType: 'jira', issueKey: 'ENG-42' }),
    ]));
    expect(result.citations).toHaveLength(0);
  });

  it('does not treat an unapproved Jira change order as governing', async () => {
    requestJira.mockResolvedValue(response({
      fields: {
        summary: 'CO-04 change: Grid B4 slab thickness',
        description: 'APPROVED CHANGE ORDER CO-04. At Grid B4 only, use a 250 mm slab.',
        status: { statusCategory: { key: 'new' } },
      },
    }));

    const result = await retrieveRfiEvidence({
      questionText: 'Concrete slab at Grid B4, Drawing S-204.',
      projectKey: 'ENG',
      existingAnalysis: { specPageId: 'page-1', changeOrderKey: 'ENG-42' },
    });

    expect(result.status).toBe('awaiting_review');
    expect(result.analysis.governingSource).toContain('03 30 00');
    expect(result.analysis.evidenceNote).toContain('not used because Jira does not show it as approved');
    expect(result.analysis.draft).not.toContain('250 mm');
  });
});
