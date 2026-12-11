import { addBusinessDays, summarizeContractClock } from '../services/contractClock';

describe('contract clock', () => {
  it('skips weekends and configured holidays when calculating deadlines', () => {
    expect(addBusinessDays('2026-12-18', 2, ['2026-12-21'])).toBe('2026-12-23');
  });

  it('extends the deadline and excludes paused business days during clarification', () => {
    const result = summarizeContractClock({
      events: [
        { type: 'started', at: '2026-12-14T00:00:00Z' },
        { type: 'paused_for_clarification', at: '2026-12-16T00:00:00Z' },
        { type: 'resumed', at: '2026-12-18T00:00:00Z' },
      ],
      responseDays: 3,
      now: '2026-12-21T00:00:00Z',
    });

    expect(result).toEqual({
      deadlineDate: '2026-12-21',
      elapsedBusinessDays: 3,
      pausedBusinessDays: 2,
      status: 'running',
      overdue: false,
    });
  });

  it('rejects invalid event transitions', () => {
    expect(() => summarizeContractClock({
      events: [
        { type: 'started', at: '2026-12-14' },
        { type: 'resumed', at: '2026-12-15' },
      ],
      responseDays: 2,
      now: '2026-12-16',
    })).toThrow('Invalid clock transition');
  });
});
