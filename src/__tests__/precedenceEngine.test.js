import { resolvePrecedence } from '../services/precedenceEngine';

describe('resolvePrecedence', () => {
  it('selects an approved change order over the specification and drawing', () => {
    const drawing = { type: 'Drawing Note', key: 'S-204' };
    const spec = { type: 'Specification Section', key: '03 30 00' };
    const changeOrder = { type: 'Approved Change Order', key: 'CO-04' };

    expect(resolvePrecedence([drawing, spec, changeOrder])).toEqual({
      winner: changeOrder,
      overridden: [spec, drawing],
      reason: 'Approved Change Order governs over lower-authority sources, including Specification Section, Drawing Note.',
    });
  });

  it('does not silently accept unsupported source types', () => {
    expect(() => resolvePrecedence([{ type: 'Email' }])).toThrow('Unsupported authority type');
  });
});
