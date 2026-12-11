const AUTHORITY_PRIORITY = Object.freeze({
  'Approved Change Order': 4,
  Addendum: 3,
  'Specification Section': 2,
  'Drawing Note': 1,
});

export function resolvePrecedence(sources) {
  if (!Array.isArray(sources)) {
    throw new Error('Sources must be provided as an array.');
  }

  if (sources.length === 0) {
    return {
      winner: null,
      overridden: [],
      reason: 'No governing source was supplied.',
    };
  }

  const ranked = sources.map((source, index) => {
    const priority = AUTHORITY_PRIORITY[source?.type];
    if (priority === undefined) {
      throw new Error(`Unsupported authority type: ${source?.type ?? 'unknown'}.`);
    }
    return { source, index, priority };
  });

  ranked.sort((left, right) => right.priority - left.priority || left.index - right.index);
  const [winner, ...overridden] = ranked;

  return {
    winner: winner.source,
    overridden: overridden.map(({ source }) => source),
    reason: `${winner.source.type} governs over lower-authority sources${overridden.length ? `, including ${overridden.map(({ source }) => source.type).join(', ')}` : ''}.`,
  };
}
