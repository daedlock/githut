/**
 * GraphQL documents for GitHub Projects. Every operation is named so the
 * fixture harness (scripts/shoot-projects.mjs) and logs can route on it.
 */

export const OWNER =
  "__typename ... on Organization { id login avatarUrl } ... on User { id login avatarUrl }";

export const PROJECT_SUMMARY = `
  id number title url shortDescription closed template public updatedAt viewerCanUpdate
  owner { ${OWNER} }
  items { totalCount }
  repositories { totalCount }
`;

export const STATUS_UPDATE =
  "id body status startDate targetDate createdAt creator { login avatarUrl }";

const FIELD = `
  ... on ProjectV2FieldCommon { id name dataType }
  ... on ProjectV2SingleSelectField { options { id name color description } }
  ... on ProjectV2MultiSelectField { multiSelectOptions { id name color description } }
  ... on ProjectV2IterationField {
    configuration {
      duration startDay
      iterations { id title startDate duration }
      completedIterations { id title startDate duration }
    }
  }
`;

const FIELD_ID = "... on ProjectV2FieldCommon { id }";

/** A project's Status field, for memberships shown outside the project (glyph + picker). */
export const STATUS_FIELD = `statusField: field(name: "Status") { ... on ProjectV2SingleSelectField { id name dataType options { id name color } } }`;

const VIEW = `
  id number name layout filter
  fields(first: 100) { nodes { ${FIELD_ID} } }
  groupByFields(first: 3) { nodes { ${FIELD_ID} } }
  verticalGroupByFields(first: 3) { nodes { ${FIELD_ID} } }
  sortByFields(first: 5) { nodes { direction field { ${FIELD_ID} } } }
`;

export const PROJECT_META = `
  ${PROJECT_SUMMARY}
  readme viewerCanClose viewerCanReopen
  fields(first: 100) { nodes { ${FIELD} } }
  views(first: 100) { nodes { ${VIEW} } }
  statusUpdates(first: 1, orderBy: { field: CREATED_AT, direction: DESC }) { nodes { ${STATUS_UPDATE} } }
  linkedRepositories: repositories(first: 100) { nodes { id name nameWithOwner } }
  archivedItems: items(first: 1, archivedStates: [ARCHIVED]) { totalCount }
`;

const REPO = "repository { id name nameWithOwner owner { login } }";
/** GitHub caps an issue at 10 assignees, so this is all of them. */
export const PEOPLE = "assignees(first: 10) { nodes { login avatarUrl } }";
/** An issue can carry up to 100; totalCount marks the set as cut short. */
const LABELS = "labels(first: 20) { totalCount nodes { id name color } }";

const CONTENT = `
  __typename
  ... on DraftIssue { id title updatedAt ${PEOPLE} }
  ... on Issue {
    id title number url state stateReason updatedAt viewerCanUpdate
    ${REPO} ${PEOPLE} ${LABELS}
    milestone { id title dueOn }
    subIssuesSummary { total completed }
    closedByPullRequestsReferences(first: 3, includeClosedPrs: true) { nodes { number state isDraft repository { nameWithOwner } } }
  }
  ... on PullRequest {
    id title number url state isDraft updatedAt viewerCanUpdate
    ${REPO} ${PEOPLE} ${LABELS}
    milestone { id title dueOn }
  }
`;

const FIELD_REF = `field { ${FIELD_ID} }`;
export const VALUES = `
  ... on ProjectV2ItemFieldTextValue { text ${FIELD_REF} }
  ... on ProjectV2ItemFieldNumberValue { number ${FIELD_REF} }
  ... on ProjectV2ItemFieldDateValue { date ${FIELD_REF} }
  ... on ProjectV2ItemFieldSingleSelectValue { optionId ${FIELD_REF} }
  ... on ProjectV2ItemFieldMultiSelectValue { options { id } ${FIELD_REF} }
  ... on ProjectV2ItemFieldIterationValue { iterationId ${FIELD_REF} }
`;

export const ITEM = `
  id fullDatabaseId isArchived createdAt updatedAt type
  content { ${CONTENT} }
  fieldValues(first: 30) { pageInfo { hasNextPage } nodes { ${VALUES} } }
`;

export const Q = {
  viewerOwners: `query ProjectOwners($after: String) {
    viewer { id login avatarUrl __typename
      organizations(first: 100, after: $after) { pageInfo { hasNextPage endCursor } nodes { id login avatarUrl __typename } }
    }
  }`,
  ownerProjects: `query OwnerProjects($login: String!, $after: String) {
    owner: repositoryOwner(login: $login) {
      ... on ProjectV2Owner {
        projectsV2(first: 50, after: $after, orderBy: { field: UPDATED_AT, direction: DESC }) {
          pageInfo { hasNextPage endCursor } nodes { ${PROJECT_SUMMARY} }
        }
      }
    }
  }`,
  repoProjects: `query RepoProjects($owner: String!, $repo: String!, $after: String) {
    repository(owner: $owner, name: $repo) {
      projectsV2(first: 50, after: $after, orderBy: { field: UPDATED_AT, direction: DESC }) {
        pageInfo { hasNextPage endCursor } nodes { ${PROJECT_SUMMARY} }
      }
    }
  }`,
  projectMeta: (
    root: "user" | "organization",
  ) => `query ProjectMeta($login: String!, $number: Int!) {
    owner: ${root}(login: $login) { projectV2(number: $number) { ${PROJECT_META} } }
  }`,
  projectItems: `query ProjectItems($id: ID!, $after: String, $archived: [ProjectV2ItemArchivedState!]) {
    node(id: $id) { ... on ProjectV2 {
      items(first: 100, after: $after, archivedStates: $archived) {
        totalCount pageInfo { hasNextPage endCursor } nodes { ${ITEM} }
      }
    } }
  }`,
  projectItem: `query ProjectItem($id: ID!) { node(id: $id) { ... on ProjectV2Item { ${ITEM} } } }`,
  itemValues: `query ProjectItemValues($id: ID!, $after: String) {
    node(id: $id) { ... on ProjectV2Item {
      fieldValues(first: 100, after: $after) { pageInfo { hasNextPage endCursor } nodes { ${VALUES} } }
    } }
  }`,
  viewMembers: `query ProjectViewMembers($id: ID!, $query: String!, $after: String, $archived: [ProjectV2ItemArchivedState!]) {
    node(id: $id) { ... on ProjectV2 {
      items(first: 100, after: $after, query: $query, archivedStates: $archived) { pageInfo { hasNextPage endCursor } nodes { id } }
    } }
  }`,
  itemDetail: `query ProjectItemDetail($id: ID!) {
    node(id: $id) {
      __typename
      ... on DraftIssue { id body }
      ... on Issue {
        id body
        parent { id number title state repository { nameWithOwner } }
        subIssues(first: 100) { nodes { id number title state stateReason repository { nameWithOwner } ${PEOPLE} } }
        blockedBy(first: 50) { nodes { id number title state repository { nameWithOwner } } }
        blocking(first: 50) { nodes { id number title state repository { nameWithOwner } } }
        closedByPullRequestsReferences(first: 25, includeClosedPrs: true) { nodes { id number title state isDraft repository { nameWithOwner } } }
        projectItems(first: 50) { nodes { id project { id title number owner { ${OWNER} } ${STATUS_FIELD} }
          status: fieldValueByName(name: "Status") { ... on ProjectV2ItemFieldSingleSelectValue { optionId name color } } } }
      }
      ... on PullRequest {
        id body
        projectItems(first: 50) { nodes { id project { id title number owner { ${OWNER} } ${STATUS_FIELD} }
          status: fieldValueByName(name: "Status") { ... on ProjectV2ItemFieldSingleSelectValue { optionId name color } } } }
      }
    }
  }`,
  contentLabels: `query ProjectContentLabels($id: ID!, $after: String) {
    node(id: $id) { ... on Labelable {
      labels(first: 100, after: $after) { pageInfo { hasNextPage endCursor } nodes { id name color } }
    } }
  }`,
  statusUpdates: `query ProjectStatusUpdates($id: ID!, $after: String) {
    node(id: $id) { ... on ProjectV2 {
      statusUpdates(first: 30, after: $after, orderBy: { field: CREATED_AT, direction: DESC }) {
        pageInfo { hasNextPage endCursor } nodes { ${STATUS_UPDATE} }
      }
    } }
  }`,
  workflows: `query ProjectWorkflows($id: ID!) {
    node(id: $id) { ... on ProjectV2 { workflows(first: 50) { nodes { id number name enabled } } } }
  }`,
  searchIssues: `query ProjectSearchIssues($q: String!) {
    search(type: ISSUE, query: $q, first: 12) { nodes {
      __typename
      ... on Issue { id number title state stateReason repository { nameWithOwner } }
      ... on PullRequest { id number title state isDraft repository { nameWithOwner } }
    } }
  }`,
  viewerRepos: `query ProjectViewerRepos($after: String) {
    viewer { repositories(first: 100, after: $after, orderBy: { field: PUSHED_AT, direction: DESC }, affiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER]) {
      pageInfo { hasNextPage endCursor }
      nodes { id name nameWithOwner owner { login } }
    } }
  }`,
  ownerTemplates: `query ProjectTemplates($login: String!) {
    owner: organization(login: $login) { projectV2Templates: projectsV2(first: 50, query: "is:template") { nodes { id title number } } }
  }`,
  repoAssignable: `query ProjectRepoPickers($owner: String!, $name: String!) {
    repository(owner: $owner, name: $name) {
      id
      labels(first: 100) { pageInfo { hasNextPage endCursor } nodes { id name color } }
      assignableUsers(first: 100) { pageInfo { hasNextPage } nodes { id login avatarUrl } }
      milestones(first: 100, states: OPEN) { pageInfo { hasNextPage endCursor } nodes { id number title dueOn } }
    }
  }`,
  repoLabels: `query ProjectRepoLabels($owner: String!, $name: String!, $after: String) {
    repository(owner: $owner, name: $name) {
      labels(first: 100, after: $after) { pageInfo { hasNextPage endCursor } nodes { id name color } }
    }
  }`,
  repoMilestones: `query ProjectRepoMilestones($owner: String!, $name: String!, $after: String) {
    repository(owner: $owner, name: $name) {
      milestones(first: 100, after: $after, states: OPEN) { pageInfo { hasNextPage endCursor } nodes { id number title dueOn } }
    }
  }`,
  repoPeople: `query ProjectRepoPeople($owner: String!, $name: String!, $query: String!) {
    repository(owner: $owner, name: $name) {
      assignableUsers(first: 50, query: $query) { nodes { id login avatarUrl } }
    }
  }`,
};
