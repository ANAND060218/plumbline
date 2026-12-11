import api, { route } from '@forge/api';
import {
  listSeedResources,
  recordSeedResource,
  deleteRfiData,
  ensureRfiSchema,
  removeSeedResource,
  saveClockEvent,
  saveRfiAnalysis,
} from './rfiStore';
import { syncRfiProperty } from './rfiProperty';

const SAMPLE_LABEL = 'plumbline-sample';
const SAMPLE_SPEC_TITLE = 'Plumbline Sample Spec Book';

const HISTORICAL_RFIS = [
  ['Answered RFI-01: Concrete curing protection', 'Approved answer: Maintain moist curing for seven days unless the approved mix submittal requires longer.'],
  ['Answered RFI-02: Reinforcement cover at slab edge', 'Approved answer: Use the cover dimension shown in the governing structural detail for the applicable exposure condition.'],
  ['Answered RFI-03: Firestop at cable tray penetration', 'Approved answer: Provide a tested firestop assembly matching the rated wall, opening, and cable-tray configuration.'],
  ['Answered RFI-04: Duct clearance above corridor ceiling', 'Approved answer: Coordinate the duct elevation with the reflected ceiling plan and preserve access to the adjacent fire damper.'],
  ['Answered RFI-05: Sleeve location at beam crossing', 'Approved answer: Do not core or sleeve through a structural beam without written structural-engineer approval.'],
  ['Answered RFI-06: Concrete placement around embedded conduit', 'Approved answer: Secure conduit before placement and maintain the specified concrete cover.'],
  ['Answered RFI-08: Firestop sealant at mixed services', 'Approved answer: Use a listed system applicable to all penetrating services and the rated assembly.'],
  ['Answered RFI-09: Mechanical equipment housekeeping pad', 'Approved answer: Confirm final dimensions against the approved equipment submittal before forming the pad.'],
  ['Answered RFI-10: Level 2 branch duct conflict', 'Approved answer: Maintain the required access zone and coordinate a revised route with the mechanical engineer.'],
  ['Answered RFI-11: Water pipe penetration through rated wall', 'Approved answer: Use an approved firestop system for the pipe material, size, insulation, and wall rating.'],
];

const CHANGE_ORDER = {
  summary: 'CO-04 Approved change: Level 3 Server Room Grid B4 slab thickness',
  description: 'APPROVED CHANGE ORDER CO-04. For the Level 3 Server Room at Grid B4 only, supersede the typical 225 mm slab thickness in Specification Section 03 30 00 with a 250 mm slab. This change does not apply outside the stated zone.',
};

const TEST_RFI = {
  summary: '[RFI-7] Drawing S-204 slab thickness discrepancy',
  description: 'Drawing S-204 shows a 200 mm concrete slab on Level 3, but Spec 03 30 00 says 225 mm. Which governs for pour next week?\n\nLocation (grid/zone) was intentionally omitted; request this clarification before recommending a governing detail.',
};

const SPEC_SECTIONS = [
  {
    heading: '03 30 00 — Cast-in-Place Concrete',
    paragraphs: [
      'Typical Level 3 floor slabs are 225 mm thick and use concrete with a specified compressive strength of 35 MPa.',
      'Coordinate slab openings and embedded services with the approved structural drawings before placement.',
    ],
  },
  {
    heading: '23 05 00 — Common Work Results for HVAC',
    paragraphs: [
      'Coordinate mechanical sleeves and openings with structural framing before installation.',
      'Maintain access to dampers, valves, and serviceable equipment after ceiling installation.',
    ],
  },
  {
    heading: '07 84 00 — Firestopping',
    paragraphs: [
      'Seal penetrations through fire-resistance-rated assemblies with a tested system suitable for the penetrating service and assembly.',
      'Record the system identifier and installation location for inspection.',
    ],
  },
];

function adfDocument(paragraphs) {
  return {
    type: 'doc',
    version: 1,
    content: paragraphs.filter(Boolean).map((text) => ({
      type: 'paragraph',
      content: [{ type: 'text', text }],
    })),
  };
}

function escapeHtml(text) {
  return text.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

function specStorage() {
  return SPEC_SECTIONS.flatMap(({ heading, paragraphs }) => [
    `<h2>${escapeHtml(heading)}</h2>`,
    ...paragraphs.map((text) => `<p>${escapeHtml(text)}</p>`),
  ]).join('');
}

async function readJson(response, operation) {
  if (!response.ok) {
    const details = await response.text();
    throw new Error(`${operation} failed with HTTP ${response.status}${details ? `: ${details}` : '.'}`);
  }
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

async function findSeedTargets() {
  const [projectResponse, spacesResponse] = await Promise.all([
    api.asUser().requestJira(route`/rest/api/3/project/search?maxResults=50`),
    api.asUser().requestConfluence(route`/wiki/api/v2/spaces?limit=100`),
  ]);
  const [projectPage, spacesPage] = await Promise.all([
    readJson(projectResponse, 'Finding a Jira project'),
    readJson(spacesResponse, 'Finding a Confluence space'),
  ]);

  const projects = projectPage.values ?? [];
  const orderedProjects = [
    ...projects.filter((candidate) => candidate.projectTypeKey === 'service_desk'),
    ...projects.filter((candidate) => candidate.projectTypeKey !== 'service_desk'),
  ];
  const space = (spacesPage.results ?? [])[0];
  if (!orderedProjects.some((candidate) => candidate.key)) {
    throw new Error('No Jira project is available to the current user. Grant project access and retry.');
  }
  if (!space?.id) {
    throw new Error('No Confluence space is available to the current user. Grant space access and retry.');
  }

  return { projects: orderedProjects, space };
}

async function findIssueType(project) {
  if (!project?.id || !project?.key) {
    return null;
  }

  const response = await api.asUser().requestJira(
    route`/rest/api/3/issuetype/project?projectId=${project.id}`,
  );
  if (!response.ok) {
    const details = await response.text();
    throw new Error(`Finding issue types for ${project.key} failed with HTTP ${response.status}${details ? `: ${details}` : '.'}`);
  }
  const issueTypes = await response.json();
  if (!Array.isArray(issueTypes)) {
    throw new Error(`Finding issue types for ${project.key} returned an unexpected response.`);
  }
  const selected = issueTypes.find((type) => /^task$/i.test(type.name) && !type.subtask)
    ?? issueTypes.find((type) => !type.subtask);
  return selected?.id ? selected : null;
}

async function findCreatableProject(projects) {
  for (const project of projects) {
    if (!project.key || !project.id) {
      continue;
    }

    const issueType = await findIssueType(project);
    if (issueType) {
      return { project, issueType };
    }
  }

  throw new Error('No accessible Jira project has an issue type this account can create. Ask a Jira admin to grant Create Issues permission in a project and retry.');
}

async function createConfluenceSpec(spaceId) {
  const response = await api.asUser().requestConfluence(route`/wiki/api/v2/pages`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      spaceId,
      status: 'current',
      title: SAMPLE_SPEC_TITLE,
      body: { representation: 'storage', value: specStorage() },
    }),
  });
  return readJson(response, 'Creating the sample Confluence specification');
}

async function createIssue(projectKey, issueTypeId, summary, description) {
  const response = await api.asUser().requestJira(route`/rest/api/3/issue`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fields: {
        project: { key: projectKey },
        issuetype: { id: issueTypeId },
        summary,
        description: adfDocument(description.split('\n')),
        labels: [SAMPLE_LABEL],
      },
    }),
  });
  return readJson(response, `Creating sample Jira issue "${summary}"`);
}

async function transitionIssueToCompleted(issueKey) {
  const transitionsResponse = await api.asUser().requestJira(
    route`/rest/api/3/issue/${issueKey}/transitions`,
  );
  const transitionsPage = await readJson(transitionsResponse, `Finding a completion transition for ${issueKey}`);
  const transition = (transitionsPage.transitions ?? []).find((candidate) =>
    candidate.to?.statusCategory?.key === 'done'
    || /^(?:done|resolved|approved|closed)$/i.test(candidate.to?.name ?? ''),
  );
  if (!transition) {
    throw new Error(`Jira has no available completed/approved transition for sample issue ${issueKey}.`);
  }

  const response = await api.asUser().requestJira(
    route`/rest/api/3/issue/${issueKey}/transitions`,
    {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ transition: { id: transition.id } }),
    },
  );
  if (!response.ok) {
    const details = await response.text();
    throw new Error(`Completing sample issue ${issueKey} failed with HTTP ${response.status}${details ? `: ${details}` : '.'}`);
  }
}

async function deleteExternalResource(resource) {
  if (resource.resource_type === 'jira_issue') {
    const response = await api.asUser().requestJira(
      route`/rest/api/3/issue/${resource.external_id}`,
      { method: 'DELETE' },
    );
    if (!response.ok && response.status !== 404) {
      const details = await response.text();
      throw new Error(`Deleting Jira issue ${resource.external_id} failed with HTTP ${response.status}${details ? `: ${details}` : '.'}`);
    }
    return;
  }

  if (resource.resource_type === 'confluence_page') {
    const response = await api.asUser().requestConfluence(
      route`/wiki/api/v2/pages/${resource.external_id}`,
      { method: 'DELETE' },
    );
    if (!response.ok && response.status !== 404) {
      const details = await response.text();
      throw new Error(`Deleting Confluence page ${resource.external_id} failed with HTTP ${response.status}${details ? `: ${details}` : '.'}`);
    }
    return;
  }

  throw new Error(`Unknown seeded resource type: ${resource.resource_type}.`);
}

async function createTrackedResource({ resourceType, create, projectKey, created }) {
  const externalResource = await create();
  if (!externalResource?.id) {
    throw new Error(`The ${resourceType} API response did not contain a resource ID.`);
  }

  const resource = {
    id: externalResource.id,
    resource_type: resourceType,
    external_id: externalResource.key ?? externalResource.id,
    project_key: projectKey ?? null,
  };
  created.push(resource);
  resource.trackerId = await recordSeedResource({
    resourceType,
    externalId: resource.external_id,
    projectKey,
  });
  return externalResource;
}

async function rollbackCreated(created) {
  const failures = [];
  for (const resource of [...created].reverse()) {
    try {
      await deleteExternalResource(resource);
      if (resource.resource_type === 'jira_issue') {
        await deleteRfiData(resource.external_id);
      }
      if (resource.trackerId) {
        await removeSeedResource(resource.trackerId);
      }
    } catch (error) {
      failures.push(error.message);
    }
  }
  return failures;
}

export async function getSampleProjectStatus() {
  await ensureRfiSchema();
  const resources = await listSeedResources();
  return {
    loaded: resources.length > 0,
    resourceCount: resources.length,
    resources,
  };
}

export async function loadSampleProject() {
  await ensureRfiSchema();
  const existing = await listSeedResources();
  if (existing.length > 0) {
    throw new Error('A Plumbline sample is already loaded. Remove it before loading another sample.');
  }

  const created = [];
  let analysisIssueKey = null;
  try {
    const { projects, space } = await findSeedTargets();
    const { project, issueType } = await findCreatableProject(projects);
    const specPage = await createTrackedResource({
      resourceType: 'confluence_page',
      create: () => createConfluenceSpec(space.id),
      created,
    });

    const historicalIssues = [];
    for (const [summary, description] of HISTORICAL_RFIS) {
      const issue = await createTrackedResource({
        resourceType: 'jira_issue',
        projectKey: project.key,
        create: () => createIssue(project.key, issueType.id, summary, description),
        created,
      });
      historicalIssues.push(issue.key);
      await transitionIssueToCompleted(issue.key);
    }

    const changeOrder = await createTrackedResource({
      resourceType: 'jira_issue',
      projectKey: project.key,
      create: () => createIssue(project.key, issueType.id, CHANGE_ORDER.summary, CHANGE_ORDER.description),
      created,
    });
    await transitionIssueToCompleted(changeOrder.key);
    const testRfi = await createTrackedResource({
      resourceType: 'jira_issue',
      projectKey: project.key,
      create: () => createIssue(project.key, issueType.id, TEST_RFI.summary, TEST_RFI.description),
      created,
    });

    analysisIssueKey = testRfi.key;
    await saveRfiAnalysis({
      issueKey: testRfi.key,
      status: 'awaiting_clarification',
      analysis: {
        sample: true,
        projectKey: project.key,
        specPageId: specPage.id,
        changeOrderKey: changeOrder.key,
        missingInformation: ['Exact Grid/Zone location'],
      },
    });
    await saveClockEvent({
      issueKey: testRfi.key,
      type: 'started',
      details: { responseDays: 5, holidays: [] },
    });
    await syncRfiProperty(testRfi.key);

    return {
      projectKey: project.key,
      projectName: project.name,
      confluenceSpaceName: space.name,
      specPageId: specPage.id,
      historicalIssueKeys: historicalIssues,
      changeOrderKey: changeOrder.key,
      testRfiKey: testRfi.key,
      resourceCount: created.length,
    };
  } catch (error) {
    const rollbackFailures = await rollbackCreated(created);
    if (analysisIssueKey) {
      try {
        await deleteRfiData(analysisIssueKey);
      } catch (cleanupError) {
        rollbackFailures.push(cleanupError.message);
      }
    }
    if (rollbackFailures.length > 0) {
      throw new Error(`${error.message} Rollback was incomplete: ${rollbackFailures.join('; ')}`);
    }
    throw error;
  }
}

export async function removeSampleProject() {
  await ensureRfiSchema();
  const resources = await listSeedResources();
  const failures = [];
  let removed = 0;

  for (const resource of resources) {
    try {
      await deleteExternalResource(resource);
      if (resource.resource_type === 'jira_issue') {
        await deleteRfiData(resource.external_id);
      }
      await removeSeedResource(resource.id);
      removed += 1;
    } catch (error) {
      failures.push(error.message);
    }
  }

  if (failures.length > 0) {
    throw new Error(`Removed ${removed} sample resources; ${failures.length} could not be removed: ${failures.join('; ')}`);
  }
  return { removed };
}

export const sampleContent = {
  historicalRfiCount: HISTORICAL_RFIS.length,
  changeOrder: CHANGE_ORDER,
  testRfi: TEST_RFI,
  specSections: SPEC_SECTIONS,
};
