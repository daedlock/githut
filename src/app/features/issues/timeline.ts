import { queryOptions, useQuery } from "@tanstack/react-query";
import { useAuthStore } from "@/app/stores/auth";
import { issueGraph } from "./graph";
import { issueKeys } from "./keys";
import { ISSUE_REF, PULL_REF, type RawRelated, type RelatedItem, toRelated } from "./relations";

// Everything that happened to an issue besides comments.
//
// GraphQL rather than REST: only there does a close say what closed it and why,
// a duplicate name the original, and sub-issues, dependencies and projects show.

export type EventActor = { login: string; avatarUrl: string };
export type EventLabel = { name: string; color: string };

type Base = { id: string; at: string; actor: EventActor | null };

export type IssueEvent = Base &
  (
    | { type: "label"; added: boolean; label: EventLabel }
    | { type: "assign"; added: boolean; login: string }
    | { type: "milestone"; added: boolean; title: string }
    | { type: "issue-type"; from: string | null; to: string | null }
    | {
        type: "closed";
        reason: string | null;
        by: RelatedItem | null;
        commit: { sha: string; url: string } | null;
        duplicateOf: RelatedItem | null;
      }
    | { type: "reopened" }
    | { type: "renamed"; from: string; to: string }
    | { type: "referenced"; source: RelatedItem; willClose: boolean }
    | { type: "commit"; sha: string; url: string; message: string }
    | { type: "linked"; added: boolean; source: RelatedItem }
    | { type: "duplicate"; added: boolean; of: RelatedItem | null }
    | { type: "locked"; reason: string | null }
    | { type: "unlocked" }
    | { type: "pinned"; added: boolean; what: "issue" | "comment" }
    | { type: "transferred"; from: string | null }
    | { type: "relation"; added: boolean; relation: Relation; item: RelatedItem }
    | { type: "project"; added: boolean; project: string }
    | { type: "project-status"; project: string; from: string | null; to: string | null }
    | { type: "discussion"; url: string | null }
    | { type: "comment-deleted"; login: string | null }
  );

export type Relation = "sub-issue" | "parent" | "blocked-by" | "blocking";

const WITH_ACTOR = `id createdAt actor { login avatarUrl }`;
const REF = `... on Issue { ${ISSUE_REF} } ... on PullRequest { ${PULL_REF} }`;

const EVENTS: Record<string, string> = {
  ClosedEvent: `stateReason duplicateOf { ${REF} } closer {
    __typename ... on Commit { abbreviatedOid url } ... on PullRequest { ${PULL_REF} } }`,
  ReopenedEvent: "",
  CrossReferencedEvent: `willCloseTarget source { ${REF} }`,
  ReferencedEvent: `commit { abbreviatedOid url messageHeadline }`,
  ConnectedEvent: `subject { ${REF} } source { ${REF} }`,
  DisconnectedEvent: `subject { ${REF} } source { ${REF} }`,
  RenamedTitleEvent: `previousTitle currentTitle`,
  LabeledEvent: `label { name color }`,
  UnlabeledEvent: `label { name color }`,
  AssignedEvent: `assignee { ... on Actor { login } }`,
  UnassignedEvent: `assignee { ... on Actor { login } }`,
  MilestonedEvent: `milestoneTitle`,
  DemilestonedEvent: `milestoneTitle`,
  LockedEvent: `lockReason`,
  UnlockedEvent: "",
  PinnedEvent: "",
  UnpinnedEvent: "",
  IssueCommentPinnedEvent: "",
  IssueCommentUnpinnedEvent: "",
  MarkedAsDuplicateEvent: `canonical { ${REF} }`,
  UnmarkedAsDuplicateEvent: `canonical { ${REF} }`,
  TransferredEvent: `fromRepository { nameWithOwner }`,
  SubIssueAddedEvent: `subIssue { ${ISSUE_REF} }`,
  SubIssueRemovedEvent: `subIssue { ${ISSUE_REF} }`,
  ParentIssueAddedEvent: `parent { ${ISSUE_REF} }`,
  ParentIssueRemovedEvent: `parent { ${ISSUE_REF} }`,
  BlockedByAddedEvent: `blockingIssue { ${ISSUE_REF} }`,
  BlockedByRemovedEvent: `blockingIssue { ${ISSUE_REF} }`,
  BlockingAddedEvent: `blockedIssue { ${ISSUE_REF} }`,
  BlockingRemovedEvent: `blockedIssue { ${ISSUE_REF} }`,
  IssueTypeAddedEvent: `issueType { name }`,
  IssueTypeChangedEvent: `issueType { name } prevIssueType { name }`,
  IssueTypeRemovedEvent: `issueType { name }`,
  AddedToProjectV2Event: `project { title }`,
  RemovedFromProjectV2Event: `project { title }`,
  ProjectV2ItemStatusChangedEvent: `previousStatus status project { title }`,
  ConvertedToDiscussionEvent: `discussion { url }`,
  CommentDeletedEvent: `deletedCommentAuthor { login }`,
};

/** "SubIssueAddedEvent" → "SUB_ISSUE_ADDED_EVENT", GitHub's name for it in a filter. */
export function itemTypeName(typename: string): string {
  return typename
    .replace(/V2/, "_V2_")
    .replace(/([a-z])([A-Z])/g, "$1_$2")
    .replace(/_+/g, "_")
    .toUpperCase();
}

const QUERY = `query IssueTimeline($owner: String!, $repo: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $repo) { issue(number: $number) {
    timelineItems(first: 100, after: $after, itemTypes: [${Object.keys(EVENTS).map(itemTypeName).join(", ")}]) {
      pageInfo { hasNextPage endCursor }
      nodes { __typename ${Object.entries(EVENTS)
        .map(([name, fields]) => `... on ${name} { ${WITH_ACTOR} ${fields} }`)
        .join("\n")} }
    }
  } }
}`;

export type RawEvent = {
  __typename: string;
  id: string;
  createdAt: string;
  actor: EventActor | null;
  // biome-ignore lint/suspicious/noExplicitAny: each event has its own fields, read by name below.
  [field: string]: any;
};

/** One GitHub event as ours; null when it says nothing the viewer can see. */
export function toIssueEvent(raw: RawEvent, number: number): IssueEvent | null {
  const base: Base = { id: raw.id, at: raw.createdAt, actor: raw.actor };
  const name = raw.__typename;
  const added = !/^(Un|De|Dis)|Removed|Unpinned/.test(name);
  const related = (relation: Relation, item: RawRelated | null): IssueEvent | null => {
    const found = toRelated(item);
    return found && { ...base, type: "relation", added, relation, item: found };
  };

  switch (name) {
    case "LabeledEvent":
    case "UnlabeledEvent":
      return raw.label && { ...base, type: "label", added, label: raw.label };
    case "AssignedEvent":
    case "UnassignedEvent":
      return raw.assignee?.login
        ? { ...base, type: "assign", added, login: raw.assignee.login }
        : null;
    case "MilestonedEvent":
    case "DemilestonedEvent":
      return { ...base, type: "milestone", added, title: raw.milestoneTitle };
    case "IssueTypeAddedEvent":
      return { ...base, type: "issue-type", from: null, to: raw.issueType?.name ?? null };
    case "IssueTypeChangedEvent":
      return {
        ...base,
        type: "issue-type",
        from: raw.prevIssueType?.name ?? null,
        to: raw.issueType?.name ?? null,
      };
    case "IssueTypeRemovedEvent":
      return { ...base, type: "issue-type", from: raw.issueType?.name ?? null, to: null };
    case "ClosedEvent":
      return {
        ...base,
        type: "closed",
        reason: raw.stateReason ?? null,
        by: raw.closer?.__typename === "PullRequest" ? toRelated(raw.closer) : null,
        commit:
          raw.closer?.__typename === "Commit"
            ? { sha: raw.closer.abbreviatedOid, url: raw.closer.url }
            : null,
        duplicateOf: toRelated(raw.duplicateOf),
      };
    case "ReopenedEvent":
      return { ...base, type: "reopened" };
    case "RenamedTitleEvent":
      return { ...base, type: "renamed", from: raw.previousTitle, to: raw.currentTitle };
    case "CrossReferencedEvent": {
      const source = toRelated(raw.source);
      return source && { ...base, type: "referenced", source, willClose: !!raw.willCloseTarget };
    }
    case "ReferencedEvent":
      return raw.commit
        ? {
            ...base,
            type: "commit",
            sha: raw.commit.abbreviatedOid,
            url: raw.commit.url,
            message: raw.commit.messageHeadline,
          }
        : null;
    case "ConnectedEvent":
    case "DisconnectedEvent": {
      // Either end can be this issue; the other one is the news.
      const subject = toRelated(raw.subject);
      const source = toRelated(raw.source);
      const other = subject?.number === number ? source : (subject ?? source);
      return other && { ...base, type: "linked", added, source: other };
    }
    case "LockedEvent":
      return { ...base, type: "locked", reason: raw.lockReason ?? null };
    case "UnlockedEvent":
      return { ...base, type: "unlocked" };
    case "PinnedEvent":
    case "UnpinnedEvent":
      return { ...base, type: "pinned", added, what: "issue" };
    case "IssueCommentPinnedEvent":
    case "IssueCommentUnpinnedEvent":
      return { ...base, type: "pinned", added, what: "comment" };
    case "MarkedAsDuplicateEvent":
    case "UnmarkedAsDuplicateEvent":
      return { ...base, type: "duplicate", added, of: toRelated(raw.canonical) };
    case "TransferredEvent":
      return { ...base, type: "transferred", from: raw.fromRepository?.nameWithOwner ?? null };
    case "SubIssueAddedEvent":
    case "SubIssueRemovedEvent":
      return related("sub-issue", raw.subIssue);
    case "ParentIssueAddedEvent":
    case "ParentIssueRemovedEvent":
      return related("parent", raw.parent);
    case "BlockedByAddedEvent":
    case "BlockedByRemovedEvent":
      return related("blocked-by", raw.blockingIssue);
    case "BlockingAddedEvent":
    case "BlockingRemovedEvent":
      return related("blocking", raw.blockedIssue);
    case "AddedToProjectV2Event":
    case "RemovedFromProjectV2Event":
      return raw.project ? { ...base, type: "project", added, project: raw.project.title } : null;
    case "ProjectV2ItemStatusChangedEvent":
      return raw.project
        ? {
            ...base,
            type: "project-status",
            project: raw.project.title,
            from: raw.previousStatus || null,
            to: raw.status || null,
          }
        : null;
    case "ConvertedToDiscussionEvent":
      return { ...base, type: "discussion", url: raw.discussion?.url ?? null };
    case "CommentDeletedEvent":
      return { ...base, type: "comment-deleted", login: raw.deletedCommentAuthor?.login ?? null };
    default:
      return null;
  }
}

/** A runaway guard, not a limit anyone should meet: 5000 events. */
const MAX_PAGES = 50;

export const issueTimelineQueryOptions = (owner: string, repo: string, number: number) =>
  queryOptions({
    queryKey: issueKeys.timeline(owner, repo, number),
    queryFn: async (): Promise<IssueEvent[]> => {
      const events: IssueEvent[] = [];
      let after: string | null = null;
      for (let page = 0; page < MAX_PAGES; page++) {
        const data: {
          repository: {
            issue: {
              timelineItems: {
                pageInfo: { hasNextPage: boolean; endCursor: string | null };
                nodes: (RawEvent | null)[];
              };
            } | null;
          } | null;
        } = await issueGraph(owner, repo, QUERY, { owner, repo, number, after });
        const items = data.repository?.issue?.timelineItems;
        if (!items) break;
        for (const node of items.nodes) {
          const event = node?.id ? toIssueEvent(node, number) : null;
          if (event) events.push(event);
        }
        if (!items.pageInfo.hasNextPage) break;
        after = items.pageInfo.endCursor;
      }
      return events;
    },
  });

export function useIssueTimeline(owner: string, repo: string, number: number, enabled: boolean) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    ...issueTimelineQueryOptions(owner, repo, number),
    enabled: enabled && !!token,
  });
}

// ─── Feed ──────────────────────────────────────────────────────────────────

/** One quiet line: a person's run of related changes. */
export type EventRow = {
  kind: "events";
  id: string;
  at: string;
  actor: EventActor | null;
  events: [IssueEvent, ...IssueEvent[]];
};
export type FeedItem<Comment> = { kind: "comment"; at: string; comment: Comment } | EventRow;

/** Changes that read better as one line than as several. */
const FAMILY: Partial<Record<IssueEvent["type"], string>> = {
  label: "labels",
  assign: "people",
  "project-status": "project",
  project: "project",
  relation: "relation",
  referenced: "referenced",
  commit: "commit",
  renamed: "renamed",
};
const RUN_MS = 60 * 60_000;

function joins(row: EventRow, event: IssueEvent): boolean {
  const [first] = row.events;
  const family = FAMILY[event.type];
  if (!family || FAMILY[first.type] !== family) return false;
  if (row.actor?.login !== event.actor?.login) return false;
  if (Date.parse(event.at) - Date.parse(row.at) > RUN_MS) return false;
  if (event.type === "relation")
    return (
      first.type === "relation" && first.relation === event.relation && first.added === event.added
    );
  return true;
}

/** What a run came to: a label added and removed again never happened. */
export function settleRun(events: IssueEvent[]): IssueEvent[] {
  const out: IssueEvent[] = [];
  for (const event of events) {
    const undone = out.findIndex(
      (earlier) =>
        (earlier.type === "label" &&
          event.type === "label" &&
          earlier.label.name === event.label.name &&
          earlier.added !== event.added) ||
        (earlier.type === "assign" &&
          event.type === "assign" &&
          earlier.login === event.login &&
          earlier.added !== event.added),
    );
    if (undone >= 0) {
      out.splice(undone, 1);
      continue;
    }
    const last = out.at(-1);
    if (
      event.type === "project-status" &&
      last?.type === "project-status" &&
      last.project === event.project
    ) {
      out[out.length - 1] = { ...event, from: last.from };
      continue;
    }
    if (event.type === "renamed" && last?.type === "renamed") {
      out.pop();
      if (event.to !== last.from) out.push({ ...event, from: last.from });
      continue;
    }
    out.push(event);
  }
  return out;
}

/** Comments and events in the order they happened, with noise folded together. */
export function buildFeed<Comment extends { created_at: string }>(
  comments: readonly Comment[],
  events: readonly IssueEvent[],
): FeedItem<Comment>[] {
  // GitHub says both "closed as duplicate of #1" and "marked as duplicate of #1".
  const duplicates = new Set(
    events.flatMap((e) => (e.type === "closed" && e.duplicateOf ? [e.duplicateOf.id] : [])),
  );
  // A pull request that links itself to the issue also mentions it.
  const linked = new Set(events.flatMap((e) => (e.type === "linked" ? [e.source.id] : [])));
  const news = events.filter(
    (e) =>
      !(e.type === "duplicate" && e.added && e.of && duplicates.has(e.of.id)) &&
      !(e.type === "referenced" && linked.has(e.source.id)),
  );

  const merged = [
    ...comments.map((comment) => ({ at: comment.created_at, comment, event: null })),
    ...news.map((event) => ({ at: event.at, comment: null, event })),
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

  const feed: FeedItem<Comment>[] = [];
  for (const { at, comment, event } of merged) {
    if (!event) {
      feed.push({ kind: "comment", at, comment });
      continue;
    }
    const last = feed.at(-1);
    if (last?.kind === "events" && joins(last, event)) {
      last.events.push(event);
      continue;
    }
    feed.push({ kind: "events", id: event.id, at, actor: event.actor, events: [event] });
  }

  return feed.flatMap((item): FeedItem<Comment>[] => {
    if (item.kind === "comment") return [item];
    const [first, ...rest] = settleRun(item.events);
    return first ? [{ ...item, events: [first, ...rest] as EventRow["events"] }] : [];
  });
}
