import api from '@forge/api';

export function messageLogger(payload) {
  console.log(`Logging message: ${payload.message}`);
  return `Logged message: ${payload.message}`;
}

export async function assignedWorkItems(payload) {
  const { userId } = payload ?? {};
  if (typeof userId !== 'string' || !/^ari:cloud:identity::user\/\S+$/.test(userId)) {
    throw new Error('Provide a valid Atlassian user ARI.');
  }

  const query = `
    query plumbline_assignedWork {
      atlassianUserAssignedJiraWorkItems(userId: ${JSON.stringify(userId)}, first: 25) {
        edges {
          node {
            ... on JiraWorkItem {
              id
              title: summary
              status {
                name
              }
            }
          }
        }
        pageInfo {
          hasNextPage
          endCursor
        }
      }
    }
  `;
  const response = await api.asUser().requestTeamworkGraph(query);
  if (!response.ok) {
    throw new Error(`Teamwork Graph request failed with status ${response.status}.`);
  }

  const result = await response.json();
  if (result.errors?.length) {
    const messages = result.errors.map((error) =>
      typeof error.message === 'string' ? error.message : 'Unknown GraphQL error',
    );
    throw new Error(`Teamwork Graph query failed: ${messages.join('; ')}`);
  }

  const connection = result.data?.atlassianUserAssignedJiraWorkItems;
  if (!connection || !Array.isArray(connection.edges)) {
    throw new Error('Teamwork Graph returned an unexpected response.');
  }

  const items = connection.edges.map(({ node }) => {
    if (!node || typeof node.id !== 'string' || typeof node.title !== 'string') {
      throw new Error('Teamwork Graph returned an invalid Jira work item.');
    }
    return {
      id: node.id,
      title: node.title,
      status: typeof node.status?.name === 'string' ? node.status.name : null,
    };
  });

  return {
    items,
    hasNextPage: connection.pageInfo?.hasNextPage === true,
    ...(items.length === 0
      ? {
          note: 'No work items were returned. There may be none visible to this user, or the required Teamwork Graph scopes may not be granted.',
        }
      : {}),
  };
}
