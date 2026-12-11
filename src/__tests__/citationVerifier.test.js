import { verifyDraftCitations } from '../services/citationVerifier';

describe('verifyDraftCitations', () => {
  const citations = [{
    id: 'SPEC-03-30-00',
    pageId: 'page-1',
    pageTitle: 'Spec Book',
    versionNumber: 2,
    text: 'Section 03 30 00 specifies a typical 225 mm slab with 35 MPa concrete.',
  }];

  it('verifies numeric facts and section references against a versioned citation', () => {
    const result = verifyDraftCitations(
      'Use a 225 mm slab of 35 MPa concrete per Section 03 30 00 [SPEC-03-30-00].',
      citations,
    );

    expect(result.verified).toBe(true);
    expect(result.verifiedCitations[0]).toMatchObject({
      pageId: 'page-1',
      pageTitle: 'Spec Book',
      versionNumber: 2,
    });
    expect(result.unverifiedSentences).toHaveLength(0);
  });

  it('flags a numeric claim absent from its cited source', () => {
    const result = verifyDraftCitations(
      'Use a 250 mm slab per Section 03 30 00 [SPEC-03-30-00].',
      citations,
    );

    expect(result.verified).toBe(false);
    expect(result.unverifiedSentences[0].reason).toContain('250 mm');
  });

  it('flags a sentence that has no source marker', () => {
    const result = verifyDraftCitations('Use a 225 mm slab.', citations);

    expect(result.verified).toBe(false);
    expect(result.unverifiedSentences[0].reason).toContain('No matching source citation');
  });

  it('keeps decimal measurements intact while splitting sentences', () => {
    const decimalCitation = [{
      id: 'DETAIL',
      pageId: 'page-2',
      pageTitle: 'Detail',
      versionNumber: 1,
      text: 'Provide a 12.5 mm separation.',
    }];

    expect(verifyDraftCitations('Provide a 12.5 mm separation [DETAIL].', decimalCitation).verified).toBe(true);
  });

  it('verifies a Jira change-order citation by issue key', () => {
    const result = verifyDraftCitations(
      'Use the approved 250 mm slab at Grid B4 [CLSD-42].',
      [{
        marker: 'CLSD-42',
        sourceType: 'jira',
        issueKey: 'CLSD-42',
        title: 'CO-04 approved change',
        text: 'Approved change order CO-04 sets a 250 mm slab at Grid B4.',
      }],
    );

    expect(result.verified).toBe(true);
    expect(result.verifiedCitations[0]).toMatchObject({
      sourceType: 'jira',
      issueKey: 'CLSD-42',
    });
  });
});
