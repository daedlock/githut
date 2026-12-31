/**
 * Fetchers and writes for GitHub Projects. Pure functions over the GitHub
 * client: hooks in ./queries.ts and ./mutations.ts own caching.
 */
import { getGitHubClient } from "@/app/lib/github/client";
import { PEOPLE, Q, STATUS_UPDATE } from "./graphql";
import type {
  Field,
  FieldValue,
  Item,
  ItemContent,
  ItemDetail,
  ItemsPage,
  OwnerKind,
  ProjectMeta,
  ProjectOwner,
  ProjectSummary,
  SelectOption,
  StatusUpdate,
  View,
} from "./types";

export const graph = <T>(query: string, variables: Record<string, unknown> = {}) =>
  getGitHubClient().graphql<T>(query, variables);

interface Page<T> {
  nodes: (T | null)[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
}

/** Follow a cursor connection to the end. */
export async function allPages<T>(
  read: (after: string | null) => Promise<Page<T> | null | undefined>,
) {
  const out: T[] = [];
  let after: string | null = null;
  for (;;) {
    const page: Page<T> | null | undefined = await read(after);
    if (!page) break;
    out.push(...page.nodes.filter((n): n is T => n !== null));
    if (!page.pageInfo.hasNextPage || !page.pageInfo.endCursor || page.pageInfo.endCursor === after)
      break;
    after = page.pageInfo.endCursor;
  }
  return out;
}

export const ownerKind = (owner: ProjectOwner): OwnerKind =>
  owner.__typename === "Organization" ? "orgs" : "users";

export const projectPath = (p: { owner: ProjectOwner; number: number }) =>
  `/projects/${ownerKind(p.owner)}/${p.owner.login}/${p.number}`;

// ─── Directory ──────────────────────────────────────────────────────────────

export async function fetchOwners(): Promise<ProjectOwner[]> {
  type R = { viewer: ProjectOwner & { organizations: Page<ProjectOwner> } };
  let viewer: ProjectOwner | null = null;
  const orgs = await allPages<ProjectOwner>(async (after) => {
    const r = await graph<R>(Q.viewerOwners, { after });
    viewer ??= {
      __typename: "User",
      id: r.viewer.id,
      login: r.viewer.login,
      avatarUrl: r.viewer.avatarUrl,
    };
    return r.viewer.organizations;
  });
  return [viewer!, ...orgs];
}

export function fetchOwnerProjects(login: string) {
  return allPages<ProjectSummary>(async (after) => {
    const r = await graph<{ owner: { projectsV2?: Page<ProjectSummary> } | null }>(
      Q.ownerProjects,
      {
        login,
        after,
      },
    );
    return r.owner?.projectsV2;
  });
}

export function fetchRepoProjects(owner: string, repo: string) {
  return allPages<ProjectSummary>(async (after) => {
    const r = await graph<{ repository: { projectsV2: Page<ProjectSummary> } | null }>(
      Q.repoProjects,
      { owner, repo, after },
    );
    if (!r.repository) throw new Error("This repository is unavailable.");
    return r.repository.projectsV2;
  });
}

// ─── Project ────────────────────────────────────────────────────────────────

const ids = (c: { nodes: ({ id?: string } | null)[] } | undefined) =>
  (c?.nodes ?? []).map((n) => n?.id).filter((id): id is string => !!id);

interface RawView {
  id: string;
  number: number;
  name: string;
  layout: View["layout"];
  filter: string | null;
  fields: { nodes: ({ id?: string } | null)[] };
  groupByFields: { nodes: ({ id?: string } | null)[] };
  verticalGroupByFields: { nodes: ({ id?: string } | null)[] };
  sortByFields: { nodes: ({ direction: "ASC" | "DESC"; field: { id?: string } } | null)[] };
}

export function normalizeView(v: RawView): View {
  return {
    id: v.id,
    number: v.number,
    name: v.name,
    layout: v.layout,
    filter: v.filter || null,
    visibleFieldIds: ids(v.fields),
    groupByFieldIds: ids(v.groupByFields),
    verticalGroupByFieldIds: ids(v.verticalGroupByFields),
    sortBy: v.sortByFields.nodes
      .filter((n): n is NonNullable<typeof n> => !!n?.field?.id)
      .map((n) => ({ fieldId: n.field.id!, direction: n.direction })),
  };
}

export async function fetchProjectMeta(kind: OwnerKind, login: string, number: number) {
  type Raw = Omit<
    ProjectMeta,
    "fields" | "views" | "latestUpdate" | "linkedRepositories" | "archivedCount"
  > & {
    fields: { nodes: ((Field & { multiSelectOptions?: SelectOption[] }) | null)[] };
    views: { nodes: (RawView | null)[] };
    statusUpdates: { nodes: StatusUpdate[] };
    linkedRepositories: { nodes: ProjectMeta["linkedRepositories"] };
    archivedItems?: { totalCount: number };
  };
  const r = await graph<{ owner: { projectV2: Raw | null } | null }>(
    Q.projectMeta(kind === "orgs" ? "organization" : "user"),
    { login, number },
  );
  const p = r.owner?.projectV2;
  if (!p) throw new ProjectUnavailable();
  const { fields, views, statusUpdates, linkedRepositories, archivedItems, ...rest } = p;
  return {
    ...rest,
    fields: fields.nodes.flatMap((f) => {
      if (!f?.id) return [];
      const { multiSelectOptions, ...field } = f;
      return [multiSelectOptions ? { ...field, options: multiSelectOptions } : field];
    }),
    views: views.nodes.filter((v): v is RawView => !!v).map(normalizeView),
    latestUpdate: statusUpdates.nodes[0] ?? null,
    linkedRepositories: linkedRepositories.nodes,
    archivedCount: archivedItems?.totalCount ?? null,
  } satisfies ProjectMeta;
}

export class ProjectUnavailable extends Error {
  constructor() {
    super("This project is unavailable to your account.");
  }
}

// ─── Items ──────────────────────────────────────────────────────────────────

interface RawValue {
  field?: { id?: string };
  text?: string;
  number?: number;
  date?: string;
  optionId?: string;
  options?: ({ id: string } | null)[] | null;
  iterationId?: string;
}

export function normalizeValues(nodes: (RawValue | null)[]): Record<string, FieldValue> {
  const out: Record<string, FieldValue> = {};
  for (const v of nodes) {
    const id = v?.field?.id;
    if (!id) continue;
    if (v.optionId != null) out[id] = { kind: "option", optionId: v.optionId };
    else if (v.options?.length)
      out[id] = { kind: "options", optionIds: v.options.flatMap((o) => (o ? [o.id] : [])) };
    else if (v.iterationId != null) out[id] = { kind: "iteration", iterationId: v.iterationId };
    else if (v.date != null) out[id] = { kind: "date", date: v.date };
    else if (v.number != null) out[id] = { kind: "number", number: v.number };
    else if (v.text != null) out[id] = { kind: "text", text: v.text };
  }
  return out;
}

// biome-ignore lint/suspicious/noExplicitAny: GraphQL union payload, narrowed by __typename.
export function normalizeContent(raw: any): ItemContent {
  const base: ItemContent = {
    type: "Redacted",
    id: null,
    title: "Restricted item",
    number: null,
    url: null,
    state: null,
    stateReason: null,
    isDraftPr: false,
    repository: null,
    assignees: [],
    labels: [],
    moreLabels: 0,
    milestone: null,
    subIssues: null,
    linkedPrs: [],
    viewerCanUpdate: false,
    updatedAt: "",
  };
  if (!raw?.__typename || !raw.id) return base;
  const people = raw.assignees?.nodes?.filter(Boolean) ?? [];
  const repo = raw.repository
    ? {
        id: raw.repository.id,
        name: raw.repository.name,
        nameWithOwner: raw.repository.nameWithOwner,
        owner: raw.repository.owner.login,
      }
    : null;
  if (raw.__typename === "DraftIssue")
    return {
      ...base,
      type: "DraftIssue",
      id: raw.id,
      title: raw.title,
      assignees: people,
      viewerCanUpdate: true,
      updatedAt: raw.updatedAt,
    };
  const labels = raw.labels?.nodes?.filter(Boolean) ?? [];
  const common = {
    ...base,
    id: raw.id,
    title: raw.title,
    number: raw.number,
    url: raw.url,
    state: raw.state,
    repository: repo,
    assignees: people,
    labels,
    moreLabels: Math.max(0, (raw.labels?.totalCount ?? labels.length) - labels.length),
    milestone: raw.milestone ?? null,
    viewerCanUpdate: !!raw.viewerCanUpdate,
    updatedAt: raw.updatedAt,
  };
  if (raw.__typename === "PullRequest")
    return { ...common, type: "PullRequest", isDraftPr: !!raw.isDraft };
  return {
    ...common,
    type: "Issue",
    stateReason: raw.stateReason ?? null,
    subIssues:
      raw.subIssuesSummary && raw.subIssuesSummary.total > 0
        ? { total: raw.subIssuesSummary.total, completed: raw.subIssuesSummary.completed }
        : null,
    linkedPrs: (raw.closedByPullRequestsReferences?.nodes ?? [])
      .filter(Boolean)
      // biome-ignore lint/suspicious/noExplicitAny: raw linked pull request.
      .map((n: any) => ({
        number: n.number,
        state: n.state,
        isDraft: !!n.isDraft,
        repository: n.repository?.nameWithOwner ?? repo?.nameWithOwner ?? "",
      })),
  };
}

// biome-ignore lint/suspicious/noExplicitAny: raw GraphQL item.
export function normalizeItem(raw: any): Item {
  return {
    id: raw.id,
    key: Number(raw.fullDatabaseId),
    isArchived: raw.isArchived,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    content: normalizeContent(raw.content),
    values: normalizeValues(raw.fieldValues?.nodes ?? []),
  };
}

/** Completes the rare item with more than 30 field values. */
async function completeValues(raw: {
  id: string;
  fieldValues: { pageInfo: { hasNextPage: boolean }; nodes: (RawValue | null)[] };
}) {
  if (!raw.fieldValues.pageInfo.hasNextPage) return raw;
  const nodes = await allPages<RawValue>(async (after) => {
    const r = await graph<{ node: { fieldValues: Page<RawValue> } | null }>(Q.itemValues, {
      id: raw.id,
      after,
    });
    return r.node?.fieldValues;
  });
  return { ...raw, fieldValues: { pageInfo: { hasNextPage: false }, nodes } };
}

export async function fetchItemsPage(
  projectId: string,
  after: string | null,
  archived = false,
): Promise<ItemsPage> {
  const r = await graph<{
    // biome-ignore lint/suspicious/noExplicitAny: raw items.
    node: { items: Page<any> & { totalCount: number } } | null;
  }>(Q.projectItems, { id: projectId, after, archived: [archived ? "ARCHIVED" : "NOT_ARCHIVED"] });
  if (!r.node) throw new ProjectUnavailable();
  const raws = await Promise.all(r.node.items.nodes.filter(Boolean).map(completeValues));
  return {
    items: raws.map(normalizeItem),
    totalCount: r.node.items.totalCount,
    endCursor: r.node.items.pageInfo.endCursor,
    hasNextPage: r.node.items.pageInfo.hasNextPage,
  };
}

export async function fetchItem(itemId: string): Promise<Item | null> {
  // biome-ignore lint/suspicious/noExplicitAny: raw item.
  const r = await graph<{ node: any }>(Q.projectItem, { id: itemId });
  return r.node ? normalizeItem(await completeValues(r.node)) : null;
}

/** Item ids GitHub's own filter engine matches for a view's saved filter. */
export async function fetchViewMembers(projectId: string, query: string, archived = false) {
  const nodes = await allPages<{ id: string }>(async (after) => {
    const r = await graph<{ node: { items: Page<{ id: string }> } | null }>(Q.viewMembers, {
      id: projectId,
      query,
      after,
      archived: [archived ? "ARCHIVED" : "NOT_ARCHIVED"],
    });
    return r.node?.items;
  });
  return new Set(nodes.map((n) => n.id));
}

export async function fetchItemDetail(contentId: string): Promise<ItemDetail> {
  // biome-ignore lint/suspicious/noExplicitAny: raw detail union.
  const { node } = await graph<{ node: any }>(Q.itemDetail, { id: contentId });
  // Never return an empty body for something we couldn't read: it would be editable.
  if (!node?.id) throw new Error("GitHub can't find this item, or your account can't see it.");
  const nodes = <T>(c: { nodes: (T | null)[] } | undefined) =>
    (c?.nodes ?? []).filter((n): n is T => !!n);
  // biome-ignore lint/suspicious/noExplicitAny: raw related issue.
  const related = (n: any) => ({
    id: n.id,
    number: n.number,
    title: n.title,
    state: n.state,
    repository: n.repository.nameWithOwner,
  });
  return {
    id: node.id,
    body: node.body ?? "",
    parent: node.parent ? related(node.parent) : null,
    // biome-ignore lint/suspicious/noExplicitAny: raw.
    subIssues: nodes<any>(node.subIssues).map((n) => ({
      ...related(n),
      stateReason: n.stateReason ?? null,
      assignees: nodes(n.assignees),
    })),
    blockedBy: nodes(node.blockedBy).map(related),
    blocking: nodes(node.blocking).map(related),
    // biome-ignore lint/suspicious/noExplicitAny: raw.
    linkedPrs: nodes<any>(node.closedByPullRequestsReferences).map((n) => ({
      ...related(n),
      isDraft: !!n.isDraft,
    })),
    // biome-ignore lint/suspicious/noExplicitAny: raw.
    memberships: nodes<any>(node.projectItems).map((n) => ({
      itemId: n.id,
      project: n.project,
      statusName: n.status?.name ?? null,
      statusColor: n.status?.color ?? null,
      statusOptionId: n.status?.optionId ?? null,
      statusField: n.project?.statusField?.id ? n.project.statusField : null,
    })),
  };
}

export function fetchStatusUpdates(projectId: string) {
  return allPages<StatusUpdate>(async (after) => {
    const r = await graph<{ node: { statusUpdates: Page<StatusUpdate> } | null }>(Q.statusUpdates, {
      id: projectId,
      after,
    });
    return r.node?.statusUpdates;
  });
}

export async function fetchWorkflows(projectId: string) {
  const r = await graph<{
    node: {
      workflows: { nodes: { id: string; number: number; name: string; enabled: boolean }[] };
    } | null;
  }>(Q.workflows, { id: projectId });
  return r.node?.workflows.nodes ?? [];
}

export interface SearchHit {
  type: "Issue" | "PullRequest";
  id: string;
  number: number;
  title: string;
  state: "OPEN" | "CLOSED" | "MERGED";
  stateReason: ItemContent["stateReason"];
  isDraft: boolean;
  repository: string;
}

export async function searchIssues(q: string): Promise<SearchHit[]> {
  // biome-ignore lint/suspicious/noExplicitAny: raw search union.
  const r = await graph<{ search: { nodes: any[] } }>(Q.searchIssues, { q });
  return r.search.nodes
    .filter((n) => n?.id)
    .map((n) => ({
      type: n.__typename,
      id: n.id,
      number: n.number,
      title: n.title,
      state: n.state,
      stateReason: n.stateReason ?? null,
      isDraft: !!n.isDraft,
      repository: n.repository.nameWithOwner,
    }));
}

type PickerRepo = { id: string; name: string; nameWithOwner: string; owner: { login: string } };

export function fetchViewerRepos() {
  return allPages<PickerRepo>(async (after) => {
    const r = await graph<{ viewer: { repositories: Page<PickerRepo> } }>(Q.viewerRepos, { after });
    return r.viewer.repositories;
  });
}

type RepoLabel = { id: string; name: string; color: string };
type RepoPerson = { id: string; login: string; avatarUrl: string };
type RepoMilestone = { id: string; number: number; title: string; dueOn: string | null };

/** The rest of a connection whose first page we already have. */
async function rest<T>(
  first: Page<T>,
  read: (after: string | null) => Promise<Page<T> | undefined>,
) {
  const nodes = first.nodes.filter((n): n is T => n !== null);
  const next = first.pageInfo;
  if (!next?.hasNextPage || !next.endCursor) return nodes;
  return [...nodes, ...(await allPages<T>((after) => read(after ?? next.endCursor)))];
}

export async function fetchRepoPickers(nameWithOwner: string) {
  const [owner, name] = nameWithOwner.split("/");
  type Repo = {
    id: string;
    labels: Page<RepoLabel>;
    assignableUsers: Page<RepoPerson>;
    milestones: Page<RepoMilestone>;
  };
  type R = { repository: Repo | null };
  const { repository } = await graph<R>(Q.repoAssignable, { owner, name });
  if (!repository) throw new Error(`${nameWithOwner} is unavailable.`);
  const [labels, milestones] = await Promise.all([
    rest(repository.labels, async (after) => {
      const r = await graph<R>(Q.repoLabels, { owner, name, after });
      return r.repository?.labels;
    }),
    rest(repository.milestones, async (after) => {
      const r = await graph<R>(Q.repoMilestones, { owner, name, after });
      return r.repository?.milestones;
    }),
  ]);
  return {
    id: repository.id,
    labels,
    people: repository.assignableUsers.nodes.filter((n): n is RepoPerson => n !== null),
    /** Big organizations: the rest is reachable by searching (fetchRepoPeople). */
    morePeople: !!repository.assignableUsers.pageInfo?.hasNextPage,
    milestones,
  };
}

export async function fetchRepoPeople(nameWithOwner: string, query: string) {
  const [owner, name] = nameWithOwner.split("/");
  const r = await graph<{ repository: { assignableUsers: { nodes: RepoPerson[] } } | null }>(
    Q.repoPeople,
    { owner, name, query },
  );
  return r.repository?.assignableUsers.nodes ?? [];
}

/** Every label on an issue or pull request, for the rare one with more than the list loads. */
export function fetchContentLabels(contentId: string) {
  return allPages<RepoLabel>(async (after) => {
    const r = await graph<{ node: { labels?: Page<RepoLabel> } | null }>(Q.contentLabels, {
      id: contentId,
      after,
    });
    return r.node?.labels;
  });
}

// ─── Writes ─────────────────────────────────────────────────────────────────

export async function mutate<T = unknown>(
  name: string,
  input: Record<string, unknown>,
  selection = "clientMutationId",
) {
  const type = `${name.charAt(0).toUpperCase()}${name.slice(1)}Input`;
  const r = await graph<{ result: T }>(
    `mutation ${type.replace(/Input$/, "")}($input: ${type}!) { result: ${name}(input: $input) { ${selection} } }`,
    { input },
  );
  return r.result;
}

export function fieldValueInput(field: Field, value: FieldValue) {
  switch (value.kind) {
    case "text":
      return { text: value.text };
    case "number":
      return { number: value.number };
    case "date":
      return { date: value.date };
    case "option":
      return { singleSelectOptionId: value.optionId };
    case "options":
      return { multiSelectOptionIds: value.optionIds };
    case "iteration":
      return { iterationId: value.iterationId };
  }
  throw new Error(`${field.name} can't be set here.`);
}

export function setItemField(
  projectId: string,
  itemId: string,
  field: Field,
  value: FieldValue | null,
) {
  const base = { projectId, itemId, fieldId: field.id };
  if (!value) return mutate("clearProjectV2ItemFieldValue", base);
  return mutate("updateProjectV2ItemFieldValue", { ...base, value: fieldValueInput(field, value) });
}

export const moveItem = (projectId: string, itemId: string, afterId: string | null) =>
  mutate("updateProjectV2ItemPosition", { projectId, itemId, ...(afterId ? { afterId } : {}) });

export async function addDraft(projectId: string, title: string, body?: string) {
  // biome-ignore lint/suspicious/noExplicitAny: raw item.
  const r = await mutate<{ projectItem: any }>(
    "addProjectV2DraftIssue",
    { projectId, title, ...(body ? { body } : {}) },
    `projectItem { id fullDatabaseId isArchived createdAt updatedAt type content { __typename ... on DraftIssue { id title updatedAt ${PEOPLE} } } fieldValues(first: 30) { pageInfo { hasNextPage } nodes { __typename } } }`,
  );
  return normalizeItem(r.projectItem);
}

export async function addExisting(projectId: string, contentId: string) {
  const r = await mutate<{ item: { id: string } }>(
    "addProjectV2ItemById",
    { projectId, contentId },
    "item { id }",
  );
  return r.item.id;
}

/** REST issue create; returns the issue's node id (used to retry the project add). */
export async function createIssue(nameWithOwner: string, title: string, body?: string) {
  const [owner, repo] = nameWithOwner.split("/") as [string, string];
  const { data } = await getGitHubClient().request("POST /repos/{owner}/{repo}/issues", {
    owner,
    repo,
    title,
    ...(body ? { body } : {}),
  });
  return data.node_id;
}

export async function convertDraft(itemId: string, repositoryId: string) {
  const r = await mutate<{ item: { id: string } }>(
    "convertProjectV2DraftIssueItemToIssue",
    { itemId, repositoryId },
    "item { id }",
  );
  return r.item.id;
}

export const archiveItem = (projectId: string, itemId: string, archived: boolean) =>
  mutate(archived ? "archiveProjectV2Item" : "unarchiveProjectV2Item", { projectId, itemId });

export const removeItem = (projectId: string, itemId: string) =>
  mutate("deleteProjectV2Item", { projectId, itemId });

export const updateDraft = (draftIssueId: string, patch: { title?: string; body?: string }) =>
  mutate("updateProjectV2DraftIssue", { draftIssueId, ...patch });

export async function updateIssue(
  content: Pick<ItemContent, "type" | "repository" | "number">,
  patch: { title?: string; body?: string; state?: "open" | "closed"; state_reason?: string },
) {
  if (!content.repository || content.number == null) throw new Error("Not a repository item.");
  const { state_reason, ...rest } = patch;
  const route =
    content.type === "PullRequest"
      ? "PATCH /repos/{owner}/{repo}/pulls/{number}"
      : "PATCH /repos/{owner}/{repo}/issues/{number}";
  await getGitHubClient().request(route, {
    owner: content.repository.owner,
    repo: content.repository.name,
    number: content.number,
    ...rest,
    // Pull requests have no close reason.
    ...(state_reason && content.type === "Issue" ? { state_reason } : {}),
  });
}

export async function setAssignees(
  content: Pick<ItemContent, "repository" | "number">,
  add: string[],
  remove: string[],
) {
  if (!content.repository || content.number == null) throw new Error("Not a repository item.");
  const client = getGitHubClient();
  const params = {
    owner: content.repository.owner,
    repo: content.repository.name,
    issue_number: content.number,
  };
  if (add.length)
    await client.request("POST /repos/{owner}/{repo}/issues/{issue_number}/assignees", {
      ...params,
      assignees: add,
    });
  if (remove.length)
    await client.request("DELETE /repos/{owner}/{repo}/issues/{issue_number}/assignees", {
      ...params,
      assignees: remove,
    });
}

/**
 * Adds and removes named labels. Never a full PUT: that would delete any label
 * we hadn't loaded, or that someone added since.
 */
export async function setLabels(
  content: Pick<ItemContent, "repository" | "number">,
  add: string[],
  remove: string[],
) {
  if (!content.repository || content.number == null) throw new Error("Not a repository item.");
  const client = getGitHubClient();
  const params = {
    owner: content.repository.owner,
    repo: content.repository.name,
    issue_number: content.number,
  };
  if (add.length)
    await client.request("POST /repos/{owner}/{repo}/issues/{issue_number}/labels", {
      ...params,
      labels: add,
    });
  for (const name of remove) {
    try {
      await client.request("DELETE /repos/{owner}/{repo}/issues/{issue_number}/labels/{name}", {
        ...params,
        name,
      });
    } catch (e) {
      // Already gone (someone else removed it): that is what was asked for.
      const gone = /label does not exist/i.test(
        (e as { response?: { data?: { message?: string } } }).response?.data?.message ?? "",
      );
      if (!gone) throw e;
    }
  }
}

export async function setMilestone(
  content: Pick<ItemContent, "repository" | "number">,
  milestone: number | null,
) {
  if (!content.repository || content.number == null) throw new Error("Not a repository item.");
  await getGitHubClient().request("PATCH /repos/{owner}/{repo}/issues/{issue_number}", {
    owner: content.repository.owner,
    repo: content.repository.name,
    issue_number: content.number,
    milestone,
  });
}

export const addSubIssue = (issueId: string, subIssueId: string) =>
  mutate("addSubIssue", { issueId, subIssueId });
export const removeSubIssue = (issueId: string, subIssueId: string) =>
  mutate("removeSubIssue", { issueId, subIssueId });
export const addBlockedBy = (issueId: string, blockingIssueId: string) =>
  mutate("addBlockedBy", { issueId, blockingIssueId });
export const removeBlockedBy = (issueId: string, blockingIssueId: string) =>
  mutate("removeBlockedBy", { issueId, blockingIssueId });

export async function createView(projectId: string, name: string, layout: View["layout"]) {
  // biome-ignore lint/suspicious/noExplicitAny: raw view.
  const r = await mutate<{ projectV2View: any }>(
    "createProjectV2View",
    { projectId, name, layout },
    "projectV2View { id number name layout filter fields(first: 100) { nodes { ... on ProjectV2FieldCommon { id } } } groupByFields(first: 3) { nodes { ... on ProjectV2FieldCommon { id } } } verticalGroupByFields(first: 3) { nodes { ... on ProjectV2FieldCommon { id } } } sortByFields(first: 5) { nodes { direction field { ... on ProjectV2FieldCommon { id } } } } }",
  );
  return normalizeView(r.projectV2View);
}

export const updateView = (
  viewId: string,
  patch: { name?: string; layout?: View["layout"]; filter?: string; visibleFieldIds?: string[] },
) =>
  mutate("updateProjectV2View", {
    viewId,
    ...(patch.name != null ? { name: patch.name } : {}),
    ...(patch.layout ? { layout: patch.layout } : {}),
    ...(patch.filter != null ? { filter: patch.filter } : {}),
    ...(patch.visibleFieldIds ? { configuration: { visibleFieldIds: patch.visibleFieldIds } } : {}),
  });

export const deleteView = (viewId: string) => mutate("deleteProjectV2View", { viewId });

export const updateProject = (
  projectId: string,
  patch: {
    title?: string;
    shortDescription?: string;
    readme?: string;
    public?: boolean;
    closed?: boolean;
  },
) => mutate("updateProjectV2", { projectId, ...patch });

export async function createProject(ownerId: string, title: string, repositoryId?: string) {
  const r = await mutate<{ projectV2: ProjectSummary }>(
    "createProjectV2",
    { ownerId, title, ...(repositoryId ? { repositoryId } : {}) },
    `projectV2 { id number title url owner { __typename ... on Organization { id login } ... on User { id login } } views(first: 1) { nodes { id } } }`,
  );
  return r.projectV2 as ProjectSummary & { views: { nodes: { id: string }[] } };
}

export async function copyProject(ownerId: string, projectId: string, title: string) {
  const r = await mutate<{ projectV2: ProjectSummary }>(
    "copyProjectV2",
    { ownerId, projectId, title, includeDraftIssues: false },
    `projectV2 { id number title url owner { __typename ... on Organization { id login } ... on User { id login } } }`,
  );
  return r.projectV2;
}

export async function postStatusUpdate(input: {
  projectId: string;
  body: string;
  status: StatusUpdate["status"];
  startDate?: string | null;
  targetDate?: string | null;
}) {
  const r = await mutate<{ statusUpdate: StatusUpdate }>(
    "createProjectV2StatusUpdate",
    {
      projectId: input.projectId,
      body: input.body,
      ...(input.status ? { status: input.status } : {}),
      ...(input.startDate ? { startDate: input.startDate } : {}),
      ...(input.targetDate ? { targetDate: input.targetDate } : {}),
    },
    `statusUpdate { ${STATUS_UPDATE} }`,
  );
  return r.statusUpdate;
}

/** Every property is sent, so clearing a date here clears it on GitHub. */
export async function editStatusUpdate(
  statusUpdateId: string,
  input: Pick<StatusUpdate, "body" | "status" | "startDate" | "targetDate">,
) {
  const r = await mutate<{ statusUpdate: StatusUpdate }>(
    "updateProjectV2StatusUpdate",
    { statusUpdateId, ...input },
    `statusUpdate { ${STATUS_UPDATE} }`,
  );
  return r.statusUpdate;
}

export const deleteStatusUpdate = (statusUpdateId: string) =>
  mutate("deleteProjectV2StatusUpdate", { statusUpdateId });

export const linkRepository = (projectId: string, repositoryId: string, link: boolean) =>
  mutate(link ? "linkProjectV2ToRepository" : "unlinkProjectV2FromRepository", {
    projectId,
    repositoryId,
  });

export async function createField(
  projectId: string,
  name: string,
  dataType: "TEXT" | "NUMBER" | "DATE" | "SINGLE_SELECT" | "ITERATION",
) {
  const r = await mutate<{ projectV2Field: Field }>(
    "createProjectV2Field",
    {
      projectId,
      name,
      dataType,
      ...(dataType === "SINGLE_SELECT"
        ? { singleSelectOptions: [{ name: "Option 1", color: "GRAY", description: "" }] }
        : {}),
    },
    "projectV2Field { ... on ProjectV2FieldCommon { id name dataType } ... on ProjectV2SingleSelectField { options { id name color description } } }",
  );
  return r.projectV2Field;
}

export const updateField = (
  fieldId: string,
  patch: {
    name?: string;
    /** Replaces every option; the same rule for ids applies. */
    singleSelectOptions?: { id?: string; name: string; color: string; description: string }[];
    iterationConfiguration?: {
      startDate: string;
      duration: number;
      /**
       * Replaces every iteration. Send the id of each one that stays: without
       * it GitHub makes a new iteration and clears the items that used the old.
       */
      iterations: { id?: string; title: string; startDate: string; duration: number }[];
    };
  },
) => mutate("updateProjectV2Field", { fieldId, ...patch });

export const deleteField = (fieldId: string) => mutate("deleteProjectV2Field", { fieldId });

export const deleteProject = (projectId: string) => mutate("deleteProjectV2", { projectId });

export const setTemplate = (projectId: string, template: boolean) =>
  mutate(template ? "markProjectV2AsTemplate" : "unmarkProjectV2AsTemplate", { projectId });
