export function toPlainText(value) {
  if (typeof value === 'string') {
    return value;
  }
  if (!value || typeof value !== 'object') {
    return '';
  }
  if (value.type === 'text' && typeof value.text === 'string') {
    return value.text;
  }
  if (!Array.isArray(value.content)) {
    return '';
  }
  return value.content.map(toPlainText).filter(Boolean).join('\n');
}
