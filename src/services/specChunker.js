const SECTION_HEADING = /^\s*(?:section\s+)?(\d{2}\s\d{2}\s\d{2})\s*(?:[—–:-]\s*|\s+)(.+?)\s*$/i;

function collectText(node, lines) {
  if (!node || typeof node !== 'object') {
    return;
  }

  if (node.type === 'text' && typeof node.text === 'string') {
    lines[lines.length - 1] = `${lines[lines.length - 1] ?? ''}${node.text}`;
    return;
  }

  if (Array.isArray(node.content)) {
    for (const child of node.content) {
      collectText(child, lines);
      if (['paragraph', 'heading', 'listItem'].includes(child?.type)) {
        lines.push('');
      }
    }
  }
}

function toPlainText(body) {
  if (typeof body === 'string') {
    const trimmed = body.trim();
    if (trimmed.startsWith('{')) {
      let parsed;
      try {
        parsed = JSON.parse(trimmed);
      } catch (error) {
        if (error instanceof SyntaxError) {
          throw new Error('The Confluence ADF body is not valid JSON.');
        }
        throw error;
      }
      return toPlainText(parsed);
    }
    return body;
  }

  const lines = [''];
  collectText(body, lines);
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function chunkSpecPage({ pageId, pageTitle, versionNumber, body }) {
  if (!pageId || !pageTitle || !Number.isInteger(versionNumber) || versionNumber < 1) {
    throw new Error('A page ID, page title, and positive page version are required.');
  }

  const lines = toPlainText(body).split(/\r?\n/);
  const sections = [];
  let current = null;

  for (const line of lines) {
    const match = line.match(SECTION_HEADING);
    if (match) {
      if (current) {
        sections.push(current);
      }
      current = {
        sectionNumber: match[1],
        title: match[2],
        text: [line.trim()],
      };
    } else if (current && line.trim()) {
      current.text.push(line.trim());
    }
  }

  if (current) {
    sections.push(current);
  }

  return sections.map((section) => ({
    ...section,
    text: section.text.join('\n'),
    pageId,
    pageTitle,
    versionNumber,
  }));
}
