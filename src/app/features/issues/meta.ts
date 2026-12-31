import {
  type QueryClient,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { toast } from "sonner";
import { describeError } from "@/app/lib/github/errors";
import { useAuthStore } from "@/app/stores/auth";
import { issueGraph } from "./graph";
import { issueKeys } from "./keys";
import { ISSUE_REF, PULL_REF, type RawRelated, type RelatedItem, toRelated } from "./relations";
import type { RepoIssue } from "./schemas";
import type { Relation } from "./timeline";
import { forgetWrite, refreshListsSoon } from "./writes";

// What REST doesn't say about an issue: what the viewer may do to it, whether
// they are subscribed, and the issues, branches and pull requests around it.

export type Subscription = "SUBSCRIBED" | "UNSUBSCRIBED" | "IGNORED";

export type IssueMeta = {
  id: string;
  isPinned: boolean;
  locked: boolean;
  lockReason: string | null;
  subscription: Subscription | null;
  /** Subscribed only through watching the whole repository. */
  watchingRepo: boolean;
  can: {
    update: boolean;
    close: boolean;
    reopen: boolean;
    delete: boolean;
    label: boolean;
    assign: boolean;
    milestone: boolean;
    type: boolean;
  };
  duplicateOf: RelatedItem | null;
  parent: RelatedItem | null;
  subIssues: RelatedItem[];
  subIssuesTotal: number;
  subIssuesDone: number;
  blockedBy: RelatedItem[];
  blocking: RelatedItem[];
  branches: { id: string; name: string; repository: string }[];
  pulls: RelatedItem[];
};

const QUERY = `query IssueMeta($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) { issue(number: $number) {
    id isPinned locked activeLockReason viewerSubscription viewerThreadSubscriptionStatus
    viewerCanUpdate viewerCanClose viewerCanReopen viewerCanDelete
    viewerCanLabel viewerCanAssign viewerCanSetMilestone viewerCanType
    duplicateOf { ... on Issue { ${ISSUE_REF} } }
    parent { ${ISSUE_REF} }
    subIssuesSummary { total completed }
    subIssues(first: 100) { nodes { ${ISSUE_REF} } }
    blockedBy(first: 50) { nodes { ${ISSUE_REF} } }
    blocking(first: 50) { nodes { ${ISSUE_REF} } }
    linkedBranches(first: 20) { nodes { id ref { name repository { nameWithOwner } } } }
    closedByPullRequestsReferences(first: 20, includeClosedPrs: true) { nodes { ${PULL_REF} } }
  } }
}`;

type Nodes<T> = { nodes: (T | null)[] | null } | null;
type RawMeta = {
  id: string;
  isPinned: boolean | null;
  locked: boolean;
  activeLockReason: string | null;
  viewerSubscription: Subscription | null;
  viewerThreadSubscriptionStatus: string | null;
  viewerCanUpdate: boolean;
  viewerCanClose: boolean;
  viewerCanReopen: boolean;
  viewerCanDelete: boolean;
  viewerCanLabel: boolean;
  viewerCanAssign: boolean;
  viewerCanSetMilestone: boolean;
  viewerCanType: boolean;
  duplicateOf: Partial<RawRelated> | null;
  parent: RawRelated | null;
  subIssuesSummary: { total: number; completed: number } | null;
  subIssues: Nodes<RawRelated>;
  blockedBy: Nodes<RawRelated>;
  blocking: Nodes<RawRelated>;
  linkedBranches: Nodes<{
    id: string;
    ref: { name: string; repository: { nameWithOwner: string } } | null;
  }>;
  closedByPullRequestsReferences: Nodes<RawRelated>;
};

const list = (nodes: Nodes<RawRelated>) => (nodes?.nodes ?? []).flatMap((n) => toRelated(n) ?? []);

export function toIssueMeta(raw: RawMeta): IssueMeta {
  return {
    id: raw.id,
    isPinned: !!raw.isPinned,
    locked: raw.locked,
    lockReason: raw.activeLockReason,
    subscription: raw.viewerSubscription,
    watchingRepo: raw.viewerThreadSubscriptionStatus === "SUBSCRIBED_TO_LIST",
    can: {
      update: raw.viewerCanUpdate,
      close: raw.viewerCanClose,
      reopen: raw.viewerCanReopen,
      delete: raw.viewerCanDelete,
      label: raw.viewerCanLabel,
      assign: raw.viewerCanAssign,
      milestone: raw.viewerCanSetMilestone,
      type: raw.viewerCanType,
    },
    duplicateOf: toRelated(raw.duplicateOf),
    parent: toRelated(raw.parent),
    subIssues: list(raw.subIssues),
    subIssuesTotal: raw.subIssuesSummary?.total ?? 0,
    subIssuesDone: raw.subIssuesSummary?.completed ?? 0,
    blockedBy: list(raw.blockedBy),
    blocking: list(raw.blocking),
    branches: (raw.linkedBranches?.nodes ?? []).flatMap((node) =>
      node?.ref
        ? [{ id: node.id, name: node.ref.name, repository: node.ref.repository.nameWithOwner }]
        : [],
    ),
    pulls: list(raw.closedByPullRequestsReferences),
  };
}

export const issueMetaQueryOptions = (owner: string, repo: string, number: number) =>
  queryOptions({
    queryKey: issueKeys.meta(owner, repo, number),
    queryFn: async (): Promise<IssueMeta> => {
      const data = await issueGraph<{ repository: { issue: RawMeta | null } | null }>(
        owner,
        repo,
        QUERY,
        { owner, repo, number },
      );
      if (!data.repository?.issue) throw new Error("GitHub didn't return this issue.");
      return toIssueMeta(data.repository.issue);
    },
  });

export function useIssueMeta(owner: string, repo: string, number: number, enabled = true) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    ...issueMetaQueryOptions(owner, repo, number),
    enabled: enabled && !!token,
  });
}

// ─── Writes ────────────────────────────────────────────────────────────────

/** Both ends of a relationship change with it, and either may be open. */
function refreshRelations(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: ["repo-issue-meta"] });
  void qc.invalidateQueries({ queryKey: ["repo-issue-timeline"] });
}

function useMetaWrite<Vars>(
  owner: string,
  repo: string,
  number: number,
  {
    send,
    apply,
    failure,
    after,
  }: {
    send: (id: string, vars: Vars) => Promise<unknown>;
    apply: (meta: IssueMeta, vars: Vars) => IssueMeta;
    failure: (vars: Vars) => string;
    after?: (qc: QueryClient, vars: Vars) => void;
  },
) {
  const qc = useQueryClient();
  const key = issueKeys.meta(owner, repo, number);
  return useMutation({
    mutationFn: (vars: Vars) => {
      const id = qc.getQueryData<IssueMeta>(key)?.id;
      if (!id) throw new Error("Reload the issue, then try again.");
      return send(id, vars);
    },
    onMutate: (vars) => {
      void qc.cancelQueries({ queryKey: key });
      const before = qc.getQueryData<IssueMeta>(key);
      if (before) qc.setQueryData<IssueMeta>(key, apply(before, vars));
      return { before };
    },
    onError: (error, vars, ctx) => {
      if (ctx?.before) qc.setQueryData(key, ctx.before);
      toast.error(failure(vars), { description: describeError(error) });
    },
    onSuccess: (_data, vars) => after?.(qc, vars),
    onSettled: () => refreshRelations(qc),
  });
}

const mutation = (name: string, input: string, types: string) =>
  `mutation(${types}) { ${name}(input: { ${input} }) { clientMutationId } }`;

export function usePinIssue(owner: string, repo: string, number: number) {
  return useMetaWrite<{ pinned: boolean }>(owner, repo, number, {
    send: (id, { pinned }) =>
      issueGraph(
        owner,
        repo,
        mutation(pinned ? "pinIssue" : "unpinIssue", "issueId: $id", "$id: ID!"),
        { id },
      ),
    apply: (meta, { pinned }) => ({ ...meta, isPinned: pinned }),
    failure: ({ pinned }) => `Couldn't ${pinned ? "pin" : "unpin"} #${number}.`,
    after: (qc) => void qc.invalidateQueries({ queryKey: issueKeys.pinned(owner, repo) }),
  });
}

export type LockReason = "OFF_TOPIC" | "TOO_HEATED" | "RESOLVED" | "SPAM";

export function useLockIssue(owner: string, repo: string, number: number) {
  return useMetaWrite<{ locked: boolean; reason?: LockReason | null }>(owner, repo, number, {
    send: (id, { locked, reason }) =>
      locked
        ? issueGraph(
            owner,
            repo,
            mutation(
              "lockLockable",
              "lockableId: $id, lockReason: $reason",
              "$id: ID!, $reason: LockReason",
            ),
            { id, reason: reason ?? null },
          )
        : issueGraph(owner, repo, mutation("unlockLockable", "lockableId: $id", "$id: ID!"), {
            id,
          }),
    apply: (meta, { locked, reason }) => ({ ...meta, locked, lockReason: reason ?? null }),
    failure: ({ locked }) => `Couldn't ${locked ? "lock" : "unlock"} #${number}.`,
  });
}

export function useSubscribeIssue(owner: string, repo: string, number: number) {
  return useMetaWrite<{ state: Subscription }>(owner, repo, number, {
    send: (id, { state }) =>
      issueGraph(
        owner,
        repo,
        mutation(
          "updateSubscription",
          "subscribableId: $id, state: $state",
          "$id: ID!, $state: SubscriptionState!",
        ),
        { id, state },
      ),
    apply: (meta, { state }) => ({ ...meta, subscription: state, watchingRepo: false }),
    failure: ({ state }) =>
      `Couldn't ${state === "SUBSCRIBED" ? "subscribe to" : "unsubscribe from"} #${number}.`,
  });
}

/** Which list of an issue a relation lives in. The parent stands alone. */
const RELATION_LIST = {
  "sub-issue": "subIssues",
  "blocked-by": "blockedBy",
  blocking: "blocking",
} as const;

export function applyRelation(
  meta: IssueMeta,
  relation: Relation,
  item: RelatedItem,
  added: boolean,
): IssueMeta {
  if (relation === "parent") return { ...meta, parent: added ? item : null };
  const field = RELATION_LIST[relation];
  const without = meta[field].filter((other) => other.id !== item.id);
  const next = { ...meta, [field]: added ? [...without, item] : without };
  if (relation !== "sub-issue") return next;
  const done = item.state === "CLOSED" ? 1 : 0;
  const change = next.subIssues.length - meta.subIssues.length;
  return {
    ...next,
    subIssuesTotal: meta.subIssuesTotal + change,
    subIssuesDone: meta.subIssuesDone + change * done,
  };
}

export function useRelateIssue(owner: string, repo: string, number: number) {
  return useMetaWrite<{ relation: Relation; item: RelatedItem; added: boolean }>(
    owner,
    repo,
    number,
    {
      send: (id, { relation, item, added }) => {
        if (relation === "sub-issue" || relation === "parent") {
          const [parent, child] = relation === "parent" ? [item.id, id] : [id, item.id];
          return issueGraph(
            owner,
            repo,
            added
              ? mutation(
                  "addSubIssue",
                  "issueId: $a, subIssueId: $b, replaceParent: true",
                  "$a: ID!, $b: ID!",
                )
              : mutation("removeSubIssue", "issueId: $a, subIssueId: $b", "$a: ID!, $b: ID!"),
            { a: parent, b: child },
          );
        }
        const [blocked, blocker] = relation === "blocking" ? [item.id, id] : [id, item.id];
        return issueGraph(
          owner,
          repo,
          mutation(
            added ? "addBlockedBy" : "removeBlockedBy",
            "issueId: $a, blockingIssueId: $b",
            "$a: ID!, $b: ID!",
          ),
          { a: blocked, b: blocker },
        );
      },
      apply: (meta, { relation, item, added }) => applyRelation(meta, relation, item, added),
      failure: ({ relation, item, added }) => {
        const what = {
          "sub-issue": "as a sub-issue",
          parent: "as the parent issue",
          "blocked-by": "as a blocker",
          blocking: "as blocked by this issue",
        }[relation];
        return `Couldn't ${added ? "add" : "remove"} #${item.number} ${what}.`;
      },
      after: (qc, { relation }) => {
        // The list's progress count comes from the issue itself.
        if (relation === "sub-issue")
          void qc.invalidateQueries({ queryKey: issueKeys.detail(owner, repo, number) });
      },
    },
  );
}

/** The issue is gone from this repository: forget it here and in the lists. */
function dropIssue(qc: QueryClient, owner: string, repo: string, number: number) {
  forgetWrite(owner, repo, number);
  qc.setQueryData<RepoIssue[]>(issueKeys.all(owner, repo), (rows) =>
    rows?.filter((row) => row.number !== number),
  );
  qc.setQueriesData<{ pages: RepoIssue[][] }>({ queryKey: issueKeys.lists(owner, repo) }, (data) =>
    data?.pages && Array.isArray(data.pages[0])
      ? { ...data, pages: data.pages.map((rows) => rows.filter((row) => row.number !== number)) }
      : data,
  );
  refreshListsSoon(qc, owner, repo);
  void qc.invalidateQueries({ queryKey: issueKeys.pinned(owner, repo) });
}

/** Failures reach the dialog that asked, so neither of these toasts. */
export function useDeleteIssue(owner: string, repo: string, number: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id }: { id: string }) =>
      issueGraph(owner, repo, mutation("deleteIssue", "issueId: $id", "$id: ID!"), { id }),
    onSuccess: () => dropIssue(qc, owner, repo, number),
  });
}

export function useTransferIssue(owner: string, repo: string, number: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      repositoryId,
      createLabels,
    }: {
      id: string;
      repositoryId: string;
      createLabels: boolean;
    }) => {
      const data = await issueGraph<{
        transferIssue: {
          issue: { number: number; repository: { nameWithOwner: string } } | null;
        };
      }>(
        owner,
        repo,
        `mutation($id: ID!, $repositoryId: ID!, $createLabels: Boolean) {
          transferIssue(input: { issueId: $id, repositoryId: $repositoryId, createLabelsIfMissing: $createLabels }) {
            issue { number repository { nameWithOwner } }
          }
        }`,
        { id, repositoryId, createLabels },
      );
      return data.transferIssue.issue;
    },
    onSuccess: () => dropIssue(qc, owner, repo, number),
  });
}

/** Label a lock or hide reason the way GitHub does. */
export function reasonLabel(reason: string): string {
  return reason.replace(/[_-]/g, " ").toLowerCase();
}
