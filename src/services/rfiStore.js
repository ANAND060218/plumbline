import { randomUUID } from 'crypto';
import { sql } from '@forge/sql';
import { runMigration } from '../sql/migration';

function timestamp(value = new Date()) {
  return value.toISOString().slice(0, 19).replace('T', ' ');
}

export async function ensureRfiSchema() {
  await runMigration();
}

export async function saveRfiAnalysis({ issueKey, status, analysis }) {
  await sql.prepare(
    'INSERT INTO rfi_records (issue_key, status, analysis_json, updated_at) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE status = VALUES(status), analysis_json = VALUES(analysis_json), updated_at = VALUES(updated_at)',
  ).bindParams(issueKey, status, JSON.stringify(analysis), timestamp()).execute();
}

export async function saveVerifiedCitation({ issueKey, citation, verified }) {
  await sql.prepare(
    'INSERT INTO citations (id, issue_key, page_id, page_title, page_version, section_number, source_text, verified) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  ).bindParams(
    randomUUID(),
    issueKey,
    citation.pageId,
    citation.pageTitle,
    citation.versionNumber,
    citation.sectionNumber,
    citation.text,
    verified ? 1 : 0,
  ).execute();
}

export async function deleteRfiCitations(issueKey) {
  await sql.prepare('DELETE FROM citations WHERE issue_key = ?').bindParams(issueKey).execute();
}

export async function saveClockEvent({ issueKey, type, at = new Date(), details = {} }) {
  await sql.prepare(
    'INSERT INTO clock_events (id, issue_key, event_type, event_at, details_json) VALUES (?, ?, ?, ?, ?)',
  ).bindParams(randomUUID(), issueKey, type, timestamp(at), JSON.stringify(details)).execute();
}

export async function saveApprovedClarification({ issueKey, question, answer, approvedBy, approvedAt = new Date() }) {
  await sql.prepare(
    'INSERT INTO approved_clarifications (id, issue_key, question, answer, approved_by, approved_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).bindParams(randomUUID(), issueKey, question, answer, approvedBy, timestamp(approvedAt)).execute();
}

export async function recordSeedResource({ resourceType, externalId, projectKey = null }) {
  const id = randomUUID();
  await sql.prepare(
    'INSERT INTO seeded_resources (id, resource_type, external_id, project_key, created_at) VALUES (?, ?, ?, ?, ?)',
  ).bindParams(id, resourceType, externalId, projectKey, timestamp()).execute();
  return id;
}

export async function listSeedResources() {
  const result = await sql.prepare(
    'SELECT id, resource_type, external_id, project_key FROM seeded_resources ORDER BY created_at DESC',
  ).execute();
  return result.rows;
}

export async function removeSeedResource(id) {
  await sql.prepare('DELETE FROM seeded_resources WHERE id = ?').bindParams(id).execute();
}

export async function deleteRfiData(issueKey) {
  await sql.prepare('DELETE FROM citations WHERE issue_key = ?').bindParams(issueKey).execute();
  await sql.prepare('DELETE FROM clock_events WHERE issue_key = ?').bindParams(issueKey).execute();
  await sql.prepare('DELETE FROM approved_clarifications WHERE issue_key = ?').bindParams(issueKey).execute();
  await sql.prepare('DELETE FROM rfi_records WHERE issue_key = ?').bindParams(issueKey).execute();
}

export async function getRfiRecord(issueKey) {
  const result = await sql.prepare(
    'SELECT issue_key, status, analysis_json, updated_at FROM rfi_records WHERE issue_key = ?',
  ).bindParams(issueKey).execute();
  const record = result.rows[0];
  return record ? { ...record, analysis: JSON.parse(record.analysis_json) } : null;
}

export async function listClockEvents(issueKey) {
  const result = await sql.prepare(
    'SELECT id, event_type, event_at, details_json FROM clock_events WHERE issue_key = ? ORDER BY event_at ASC',
  ).bindParams(issueKey).execute();
  return result.rows.map((row) => ({
    id: row.id,
    type: row.event_type,
    at: row.event_at,
    details: JSON.parse(row.details_json),
  }));
}

export async function listRfiRecords(limit = 25) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 25) {
    throw new Error('RFI record limit must be an integer between 1 and 25.');
  }
  const result = await sql.prepare(
    'SELECT issue_key, status, analysis_json, updated_at FROM rfi_records ORDER BY updated_at DESC LIMIT ?',
  ).bindParams(limit).execute();
  return result.rows.map((row) => ({
    ...row,
    analysis: JSON.parse(row.analysis_json),
  }));
}

export async function listCitations(issueKey) {
  const result = await sql.prepare(
    'SELECT id, page_id, page_title, page_version, section_number, source_text, verified FROM citations WHERE issue_key = ? ORDER BY section_number',
  ).bindParams(issueKey).execute();
  return result.rows.map((row) => ({
    id: row.id,
    pageId: row.page_id,
    pageTitle: row.page_title,
    versionNumber: row.page_version,
    sectionNumber: row.section_number,
    text: row.source_text,
    verified: Number(row.verified) === 1,
  }));
}
