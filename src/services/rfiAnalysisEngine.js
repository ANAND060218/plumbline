import { toPlainText } from './adfText';

export function isRfiIssue(issue) {
  const fields = issue?.fields ?? {};
  const issueType = fields.issuetype?.name ?? issue?.issueType?.name ?? '';
  const summary = fields.summary ?? issue?.summary ?? '';
  const labels = fields.labels ?? issue?.labels ?? [];
  return /(?:^|\b)rfi(?:\b|[-\s])/i.test(issueType)
    || labels.some((label) => typeof label === 'string' && /^(?:plumbline-)?rfi$/i.test(label))
    || /^\s*\[?RFI(?:-\d+)?\]?[:\s-]/i.test(summary);
}

function getDiscipline(text) {
  if (/\bfire\s?stop(?:ping)?\b|\brated wall\b|\bfire damper\b/i.test(text)) {
    return 'fire-life-safety';
  }
  if (/\bhvac\b|\bduct\b|\bmechanical\b|\bpipe\b/i.test(text)) {
    return 'mechanical';
  }
  if (/\belectrical\b|\bcable tray\b|\bconduit\b/i.test(text)) {
    return 'electrical';
  }
  if (/\bconcrete\b|\bslab\b|\bstructural\b|\breinforcement\b|\bbeam\b/i.test(text)) {
    return 'structural';
  }
  return 'unclassified';
}

function getUrgency(text) {
  if (/\b(today|tomorrow|immediately|urgent|critical|crew waiting|work stopped)\b/i.test(text)) {
    return 'high';
  }
  if (/\b(pour|next week|deadline|schedule)\b/i.test(text)) {
    return 'medium';
  }
  return 'normal';
}

export function analyzeRfiQuestion({ summary = '', description = '' } = {}) {
  if (typeof summary !== 'string') {
    throw new Error('RFI summary must be a string.');
  }

  const questionText = [summary, toPlainText(description)].filter(Boolean).join('\n').trim();
  const missingInformation = [];

  if (!questionText) {
    missingInformation.push('RFI question');
  }
  if (!/\b(?:grid|zone|area|room|bay|column)\s*(?:[A-Z]{1,3}[- ]?)?\d+[A-Z]?\b/i.test(questionText)) {
    missingInformation.push('Exact grid/zone or room location');
  }
  if (!/\b[A-Z]{1,3}[- ]\d{2,}\b/i.test(questionText)) {
    missingInformation.push('Affected drawing sheet or detail');
  }

  const clarificationQuestions = [];
  if (missingInformation.includes('Exact grid/zone or room location')) {
    clarificationQuestions.push('Which exact grid, zone, or room is affected?');
  }
  if (missingInformation.includes('Affected drawing sheet or detail')) {
    clarificationQuestions.push('Which drawing sheet or detail should be reviewed?');
  }

  return {
    status: missingInformation.length > 0 ? 'awaiting_clarification' : 'evidence_pending',
    discipline: getDiscipline(questionText),
    urgency: getUrgency(questionText),
    questionText,
    missingInformation,
    clarificationQuestion: clarificationQuestions.join(' '),
    note: 'No answer has been drafted; source evidence and citations must be retrieved and verified first.',
  };
}
