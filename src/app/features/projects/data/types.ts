/**
 * GitHub Projects (v2) shapes as Githut reads them. Server data only: these
 * live in TanStack Query, never in a store.
 */

export type OwnerKind = "users" | "orgs";

export interface ProjectOwner {
  __typename: "Organization" | "User";
  id: string;
  login: string;
  avatarUrl?: string;
}

export type Health = "ON_TRACK" | "AT_RISK" | "OFF_TRACK" | "COMPLETE" | "INACTIVE";

export interface StatusUpdate {
  id: string;
  body: string;
  status: Health | null;
  startDate: string | null;
  targetDate: string | null;
  createdAt: string;
  creator: { login: string; avatarUrl: string } | null;
}

export interface ProjectSummary {
  id: string;
  number: number;
  title: string;
  url: string;
  shortDescription: string | null;
  closed: boolean;
  template: boolean;
  public: boolean;
  updatedAt: string;
  viewerCanUpdate: boolean;
  owner: ProjectOwner;
  items: { totalCount: number };
  repositories: { totalCount: number };
}

export type FieldType =
  | "TITLE"
  | "ASSIGNEES"
  | "LABELS"
  | "LINKED_PULL_REQUESTS"
  | "MILESTONE"
  | "REPOSITORY"
  | "REVIEWERS"
  | "PARENT_ISSUE"
  | "SUB_ISSUES_PROGRESS"
  | "ISSUE_TYPE"
  | "TRACKS"
  | "TRACKED_BY"
  | "TEXT"
  | "NUMBER"
  | "DATE"
  | "SINGLE_SELECT"
  | "ITERATION"
  | "CREATED"
  | "UPDATED"
  | "CLOSED"
  | "MULTI_SELECT";

export type OptionColor =
  | "GRAY"
  | "BLUE"
  | "GREEN"
  | "YELLOW"
  | "ORANGE"
  | "RED"
  | "PINK"
  | "PURPLE";

export interface SelectOption {
  id: string;
  name: string;
  color: OptionColor;
  description?: string;
}

export interface Iteration {
  id: string;
  title: string;
  startDate: string;
  duration: number;
}

export interface Field {
  id: string;
  name: string;
  dataType: FieldType;
  options?: SelectOption[];
  configuration?: {
    duration: number;
    startDay: number;
    iterations: Iteration[];
    completedIterations: Iteration[];
  };
}

export type Layout = "TABLE_LAYOUT" | "BOARD_LAYOUT" | "ROADMAP_LAYOUT";

export interface View {
  id: string;
  number: number;
  name: string;
  layout: Layout;
  filter: string | null;
  visibleFieldIds: string[];
  groupByFieldIds: string[];
  verticalGroupByFieldIds: string[];
  sortBy: { fieldId: string; direction: "ASC" | "DESC" }[];
}

export interface ProjectMeta extends ProjectSummary {
  readme: string | null;
  viewerCanClose: boolean;
  viewerCanReopen: boolean;
  fields: Field[];
  views: View[];
  latestUpdate: StatusUpdate | null;
  linkedRepositories: { id: string; nameWithOwner: string; name: string }[];
  /** Archived items, for the toolbar's Archived count before that list loads. */
  archivedCount: number | null;
}

export interface Person {
  login: string;
  avatarUrl: string;
}

export interface Label {
  id: string;
  name: string;
  color: string;
}

export interface RepoRef {
  id: string;
  name: string;
  nameWithOwner: string;
  owner: string;
}

export type ContentType = "Issue" | "PullRequest" | "DraftIssue" | "Redacted";

export interface ItemContent {
  type: ContentType;
  /** Node id of the issue, pull request or draft. */
  id: string | null;
  title: string;
  number: number | null;
  url: string | null;
  /** OPEN / CLOSED / MERGED, null for drafts. */
  state: "OPEN" | "CLOSED" | "MERGED" | null;
  stateReason: "COMPLETED" | "NOT_PLANNED" | "REOPENED" | "DUPLICATE" | null;
  isDraftPr: boolean;
  repository: RepoRef | null;
  assignees: Person[];
  labels: Label[];
  /** Labels on the issue beyond the ones loaded in `labels`. */
  moreLabels: number;
  milestone: { id: string; title: string; dueOn: string | null } | null;
  subIssues: { total: number; completed: number } | null;
  linkedPrs: {
    number: number;
    state: "OPEN" | "CLOSED" | "MERGED";
    isDraft: boolean;
    /** owner/name; the PR can live in another repository than the issue. */
    repository: string;
  }[];
  viewerCanUpdate: boolean;
  updatedAt: string;
}

/** One project field's value on an item. */
export type FieldValue =
  | { kind: "text"; text: string }
  | { kind: "number"; number: number }
  | { kind: "date"; date: string }
  | { kind: "option"; optionId: string }
  | { kind: "options"; optionIds: string[] }
  | { kind: "iteration"; iterationId: string };

export interface Item {
  id: string;
  /** Numeric key for SelectionRoot (ProjectV2Item.fullDatabaseId). */
  key: number;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
  content: ItemContent;
  /** Keyed by field id. */
  values: Record<string, FieldValue>;
}

export interface ItemsPage {
  items: Item[];
  totalCount: number;
  endCursor: string | null;
  hasNextPage: boolean;
}

export interface ItemDetail {
  id: string;
  body: string;
  /** The issue this one is a sub-issue of. */
  parent: RelatedIssue | null;
  /** Sub-issues of an issue. */
  subIssues: {
    id: string;
    number: number;
    title: string;
    state: "OPEN" | "CLOSED";
    stateReason: ItemContent["stateReason"];
    repository: string;
    assignees: Person[];
  }[];
  blockedBy: RelatedIssue[];
  blocking: RelatedIssue[];
  linkedPrs: {
    id: string;
    number: number;
    title: string;
    state: "OPEN" | "CLOSED" | "MERGED";
    isDraft: boolean;
    repository: string;
  }[];
  memberships: {
    itemId: string;
    project: { id: string; title: string; number: number; owner: ProjectOwner };
    statusName: string | null;
    statusColor: OptionColor | null;
    statusOptionId: string | null;
    /** The project's Status field (options), for the glyph. */
    statusField: Field | null;
  }[];
}

export interface RelatedIssue {
  id: string;
  number: number;
  title: string;
  state: "OPEN" | "CLOSED";
  repository: string;
}
