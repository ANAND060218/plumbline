import api, { route } from '@forge/api';
import { chunkSpecPage } from './specChunker';
import { resolvePrecedence } from './precedenceEngine';
import { verifyDraftCitations } from './citationVerifier';
import { toPlainText } from './adfText';
import { readJiraIssue } from './jiraIssue';

const STOP_WORDS = new Set([
  'about', 'after', 'against', 'and', 'are', 'but', 'can', 'does', 'for', 'from',
  'governs', 'into', 'level', 'next', 'of', 'our', 'please', 'says', 'shows',
  'spec', 'that', 'the', 'their', 'this', 'which', 'with', 'would',
]);

function getTerms(text) {
  return [...new Set((text.toLowerCase().match(/[a-z0-9-]+/g) ?? [])
    .filter((term) => term.length > 2 && !STOP_WORDS.has(term)))];
}

function rankSections(questionText, sections) {
  const terms = getTerms(questionText);
  return sections.map((section) => {
    const text = section.text.toLowerCase();
    return {
      section,
      score: terms.reduce((score, term) => score + (text.includes(term) ? 1 : 0), 0),
    };
  })
    .filter(({ score }) => score > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, 3)
    .map(({ section }) => section);
}

async function requestPageById(pageId, userId) {
  const response = await api.asUser(userId).requestConfluence(
    route`/wiki/api/v2/pages/${pageId}?body-format=atlas_doc_format`,
  );
  if (response.status === 403 || response.status === 404) {
    return null;
  }
  if (!response.ok) {
    const details = await response.text();
    throw new Error(`Reading Confluence page ${pageId} failed with HTTP ${response.status}${details ? `: ${details}` : '.'}`);
  }
  return response.json();
}

async function requestPagesByTitle(title, userId) {
  const response = await api.asUser(userId).requestConfluence(
    route`/wiki/api/v2/pages?title=${title}&limit=25&body-format=atlas_doc_format`,
  );
  if (response.status === 403 || response.status === 404) {
    return [];
  }
  if (!response.ok) {
    const details = await response.text();
    throw new Error(`Searching Confluence pages for "${title}" failed with HTTP ${response.status}${details ? `: ${details}` : '.'}`);
  }
  const result = await response.json();
  return result.results ?? [];
}

async function findSpecPage({ pageId, projectKey, projectName, userId }) {
  if (pageId) {
    const page = await requestPageById(pageId, userId);
    return page
      ? { page, note: null }
      : { page: null, note: `The configured Confluence spec page ${pageId} is not accessible to the current user.` };
  }

  const titles = [
    projectKey ? `${projectKey} Spec Book` : null,
    projectKey ? `${projectKey} Specifications` : null,
    projectName ? `${projectName} Specifications` : null,
    'Spec Book',
  ].filter(Boolean);
  const pagesById = new Map();
  for (const title of titles) {
    const pages = await requestPagesByTitle(title, userId);
    for (const page of pages) {
      if (page.status === 'current' && /spec|specification/i.test(page.title)) {
        pagesById.set(page.id, page);
      }
    }
  }

  const candidates = [...pagesById.values()];
  const projectMatches = candidates.filter((page) =>
    [projectKey, projectName].filter(Boolean).some((term) =>
      page.title.toLowerCase().includes(term.toLowerCase()),
    ),
  );
  if (projectMatches.length === 1) {
    return { page: projectMatches[0], note: null };
  }
  if (projectMatches.length > 1 || candidates.length > 1) {
    return { page: null, note: 'Multiple accessible specification pages matched; configure one for this Jira project instead of choosing arbitrarily.' };
  }
  if (candidates.length === 1) {
    return { page: candidates[0], note: null };
  }
  return { page: null, note: 'No accessible Confluence specification page was found for this project; results may be incomplete.' };
}

function toSpecSources(page, questionText) {
  const body = page.body?.atlas_doc_format?.value ?? page.body?.atlas_doc_format ?? null;
  if (!body || !page.version?.number) {
    return [];
  }
  const sections = chunkSpecPage({
    pageId: page.id,
    pageTitle: page.title,
    versionNumber: page.version.number,
    body,
  });

  return rankSections(questionText, sections).slice(0, 1).map((section) => ({
    type: 'Specification Section',
    marker: `SPEC-${section.sectionNumber.replace(/\s+/g, '-')}`,
    sourceType: 'confluence',
    pageId: section.pageId,
    pageTitle: section.pageTitle,
    versionNumber: section.versionNumber,
    sectionNumber: section.sectionNumber,
    title: `${section.sectionNumber} ${section.title}`,
    text: section.text,
  }));
}

function getGrid(text) {
  return text.match(/\bgrid\s+([A-Z]{1,3}[- ]?\d+[A-Z]?)\b/i)?.[1]
    ?.replace(/[\s-]/g, '')
    .toLowerCase() ?? null;
}

async function getApplicableChangeOrder(issueKey, questionText, userId) {
  if (!issueKey) {
    return { source: null, note: null };
  }

  const issue = await readJiraIssue(issueKey, ['summary', 'description', 'status'], userId);
  const text = [issue.fields?.summary, toPlainText(issue.fields?.description)].filter(Boolean).join('\n');
  const status = issue.fields?.status?.statusCategory?.key ?? issue.fields?.status?.name ?? '';
  if (!/approved\s+change\s+order/i.test(text) || !/^(?:done|resolved|approved|closed)$/i.test(status)) {
    return {
      source: null,
      note: `Candidate change order ${issueKey} was not used because Jira does not show it as approved or complete.`,
    };
  }

  const questionGrid = getGrid(questionText);
  const changeOrderGrid = getGrid(text);
  if (!questionGrid || questionGrid !== changeOrderGrid) {
    return {
      source: null,
      note: `Change order ${issueKey} applies only to Grid ${changeOrderGrid ?? 'not specified'}; the RFI location does not match that scope.`,
    };
  }

  return {
    source: {
      type: 'Approved Change Order',
      marker: issueKey,
      sourceType: 'jira',
      issueKey,
      title: issue.fields?.summary ?? issueKey,
      text,
    },
    note: null,
  };
}

function sourceSentences(text, marker) {
  return text.split(/(?<=[.!?])\s+|\r?\n/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence && !/^\d{2}\s\d{2}\s\d{2}\s*[—–:-]/.test(sentence))
    .map((sentence) => `${sentence.replace(/[.!?]+$/, '')} [${marker}].`);
}

function createDraft(winner, reason) {
  const sentences = sourceSentences(winner.text, winner.marker);
  sentences.push(`Governing source: ${winner.title}; ${reason.replace(/[.!?]+$/, '')} [${winner.marker}].`);
  return sentences.join(' ');
}

function uniqueCitations(citations) {
  return [...new Map(citations.map((citation) => [citation.marker, citation])).values()];
}

export async function retrieveRfiEvidence({ questionText, projectKey, projectName, existingAnalysis = {}, userId }) {
  const { page, note: pageNote } = await findSpecPage({
    pageId: existingAnalysis.specPageId,
    projectKey,
    projectName,
    userId,
  });
  if (!page) {
    return {
      status: 'evidence_pending',
      analysis: {
        draft: null,
        evidenceComplete: false,
        note: pageNote,
      },
      citations: [],
    };
  }

  const specSources = toSpecSources(page, questionText);
  if (specSources.length === 0) {
    return {
      status: 'evidence_pending',
      analysis: {
        draft: null,
        evidenceComplete: false,
        specPageId: page.id,
        specPageTitle: page.title,
        specVersion: page.version?.number ?? null,
        note: 'The current specification page did not contain a numbered section relevant to this RFI.',
      },
      citations: [],
    };
  }

  const changeOrderResult = await getApplicableChangeOrder(existingAnalysis.changeOrderKey, questionText, userId);
  const sources = [...specSources, ...(changeOrderResult.source ? [changeOrderResult.source] : [])];
  const precedence = resolvePrecedence(sources);
  const draft = createDraft(precedence.winner, precedence.reason);
  const verification = verifyDraftCitations(draft, sources);
  if (!verification.verified) {
    return {
      status: 'evidence_pending',
      analysis: {
        draft: null,
        evidenceComplete: false,
        unverifiedSentences: verification.unverifiedSentences,
        note: 'Citation verification failed; no draft was released for review.',
      },
      citations: [],
    };
  }

  return {
    status: 'awaiting_review',
    analysis: {
      draft,
      evidenceComplete: true,
      governingSource: precedence.winner.title,
      precedenceReason: precedence.reason,
      overriddenSources: precedence.overridden.map((source) => source.title),
      verifiedCitations: uniqueCitations(verification.verifiedCitations),
      ...(changeOrderResult.note ? { evidenceNote: changeOrderResult.note } : {}),
      specPageId: page.id,
      specPageTitle: page.title,
      specVersion: page.version.number,
    },
    citations: specSources.filter((source) =>
      verification.verifiedCitations.some((citation) => citation.marker === source.marker),
    ),
  };
}
