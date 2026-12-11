import { analyzeRfiQuestion, isRfiIssue } from '../services/rfiAnalysisEngine';

describe('RFI analysis engine', () => {
  it('holds a concrete discrepancy for missing grid/zone details', () => {
    const analysis = analyzeRfiQuestion({
      summary: '[RFI-7] Drawing S-204 slab thickness discrepancy',
      description: {
        type: 'doc',
        content: [{
          type: 'paragraph',
          content: [{ type: 'text', text: 'Drawing S-204 shows a 200 mm slab, but the spec says 225 mm. Which governs for pour next week?' }],
        }],
      },
    });

    expect(analysis).toMatchObject({
      status: 'awaiting_clarification',
      discipline: 'structural',
      urgency: 'medium',
      missingInformation: ['Exact grid/zone or room location'],
      clarificationQuestion: 'Which exact grid, zone, or room is affected?',
    });
    expect(analysis.note).toContain('No answer has been drafted');
  });

  it('moves complete RFI details to evidence retrieval without inventing an answer', () => {
    const analysis = analyzeRfiQuestion({
      summary: 'RFI-12: slab detail at Grid B4',
      description: 'Drawing S-204 shows a 200 mm slab at Grid B4. Please confirm the governing requirement.',
    });

    expect(analysis).toMatchObject({
      status: 'evidence_pending',
      missingInformation: [],
    });
  });

  it('recognizes RFI issue types and labels without matching ordinary work', () => {
    expect(isRfiIssue({ fields: { issuetype: { name: 'RFI' }, summary: 'Slab question' } })).toBe(true);
    expect(isRfiIssue({ fields: { labels: ['plumbline-rfi'], summary: 'Slab question' } })).toBe(true);
    expect(isRfiIssue({ fields: { issuetype: { name: 'Task' }, summary: 'Update drawing register' } })).toBe(false);
  });
});
