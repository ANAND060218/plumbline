const MEASUREMENT_PATTERN = /\b\d+(?:\.\d+)?\s?(?:mm|cm|m|km|inches|inch|in|ft|feet|yd|psi|ksi|kpa|mpa|gpa|kn|n|kg|lb|lbs|°c|°f)\b/gi;
const SECTION_PATTERN = /\b(?:section\s*)?\d{2}\s\d{2}\s\d{2}\b/gi;

function normalizeFact(value) {
  return value.toLocaleLowerCase().replace(/\s+/g, ' ').trim();
}

function extractFacts(sentence) {
  return [
    ...sentence.matchAll(MEASUREMENT_PATTERN),
    ...sentence.matchAll(SECTION_PATTERN),
  ].map(([fact]) => fact.trim());
}

function findSourceForMarker(marker, citations) {
  return citations.find((citation) => {
    const key = citation.marker ?? citation.id;
    return typeof key === 'string' && key === marker;
  });
}

export function verifyDraftCitations(draft, citations) {
  if (typeof draft !== 'string' || !Array.isArray(citations)) {
    throw new Error('A draft string and citations array are required.');
  }

  const unverifiedSentences = [];
  const verifiedCitations = [];

  for (const rawSentence of draft.split(/(?<=[.!?])\s+(?=[A-Z\[])/)) {
    const sentence = rawSentence.trim();
    if (!sentence) {
      continue;
    }

    const markers = [...sentence.matchAll(/\[([^\]]+)\]/g)].map(([, marker]) => marker);
    const facts = extractFacts(sentence);
    const sources = markers.map((marker) => findSourceForMarker(marker, citations)).filter(Boolean);
    const invalidFacts = facts.filter((fact) =>
      !sources.some((source) => normalizeFact(source.text ?? '').includes(normalizeFact(fact))),
    );

    if (sources.length === 0 || invalidFacts.length > 0) {
      unverifiedSentences.push({
        sentence,
        reason: sources.length === 0
          ? 'No matching source citation was provided.'
          : `Source text does not contain: ${invalidFacts.join(', ')}.`,
      });
      continue;
    }

    for (const source of sources) {
      const sourceType = source.sourceType ?? 'confluence';
      const hasSourceReference = sourceType === 'jira'
        ? typeof source.issueKey === 'string' && source.issueKey.length > 0
        : Number.isInteger(source.versionNumber) && Boolean(source.pageId);
      if (!hasSourceReference) {
        unverifiedSentences.push({
          sentence,
          reason: 'A cited source is missing its required source identifier or version.',
        });
        continue;
      }
      verifiedCitations.push({
        marker: source.marker ?? source.id,
        sourceType,
        title: source.title ?? source.pageTitle ?? '',
        text: source.text,
        ...(sourceType === 'jira'
          ? { issueKey: source.issueKey }
          : {
              pageId: source.pageId,
              pageTitle: source.pageTitle,
              versionNumber: source.versionNumber,
              sectionNumber: source.sectionNumber,
            }),
      });
    }
  }

  return {
    verified: unverifiedSentences.length === 0,
    verifiedCitations,
    unverifiedSentences,
  };
}
