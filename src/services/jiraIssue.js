import api, { route } from '@forge/api';

export async function readJiraIssue(issueKey, fields, userId) {
  const response = await api.asUser(userId).requestJira(
    route`/rest/api/3/issue/${issueKey}?fields=${fields.join(',')}`,
  );
  if (!response.ok) {
    const details = await response.text();
    throw new Error(`Reading Jira issue ${issueKey} failed with HTTP ${response.status}${details ? `: ${details}` : '.'}`);
  }
  return response.json();
}
