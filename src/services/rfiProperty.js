import api, { route } from '@forge/api';
import { getRfiRecord, listCitations, listClockEvents } from './rfiStore';

const PROPERTY_KEY = 'plumbline-analysis';
const MAX_PROPERTY_BYTES = 32768;

async function readError(response, operation) {
  const details = await response.text();
  return new Error(`${operation} failed with HTTP ${response.status}${details ? `: ${details}` : '.'}`);
}

export async function getRfiProperty(issueKey, userId) {
  const response = await api.asUser(userId).requestJira(
    route`/rest/api/3/issue/${issueKey}/properties/${PROPERTY_KEY}`,
  );
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw await readError(response, `Reading Plumbline analysis for ${issueKey}`);
  }

  const property = await response.json();
  const value = property?.value?.schemaVersion === 1
    ? property.value
    : property?.value?.value;
  if (
    value?.schemaVersion !== 1
    || value.issueKey !== issueKey
    || typeof value.status !== 'string'
    || !value.analysis
  ) {
    const rawValue = property?.value;
    const shape = {
      responseKeys: Object.keys(property ?? {}),
      valueType: typeof rawValue,
      valueKeys: rawValue && typeof rawValue === 'object' ? Object.keys(rawValue) : [],
      schemaVersionType: typeof value?.schemaVersion,
    };
    throw new Error(`The Plumbline analysis property for ${issueKey} has an unsupported or invalid format: ${JSON.stringify(shape)}.`);
  }
  const analysis = { ...value.analysis };
  if (typeof analysis.status === 'string' && analysis.status !== value.status) {
    analysis.status = value.status;
  }
  if (analysis.evidenceComplete && analysis.note) {
    analysis.note = null;
  }
  return { ...value, analysis };
}

export async function syncRfiProperty(issueKey, userId) {
  const record = await getRfiRecord(issueKey);
  if (!record) {
    return null;
  }

  const [citations, clockEvents] = await Promise.all([
    listCitations(issueKey),
    listClockEvents(issueKey),
  ]);
  const value = {
    schemaVersion: 1,
    issueKey,
    status: record.status,
    analysis: record.analysis,
    citations,
    clockEvents,
    updatedAt: record.updated_at,
  };
  const serializedValue = JSON.stringify(value);
  if (Buffer.byteLength(serializedValue, 'utf8') > MAX_PROPERTY_BYTES) {
    throw new Error(`Plumbline analysis for ${issueKey} exceeds Jira's 32,768-byte issue-property limit.`);
  }

  const response = await api.asUser(userId).requestJira(
    route`/rest/api/3/issue/${issueKey}/properties/${PROPERTY_KEY}`,
    {
      method: 'PUT',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: serializedValue,
    },
  );
  if (!response.ok) {
    throw await readError(response, `Writing Plumbline analysis for ${issueKey}`);
  }
  return value;
}
