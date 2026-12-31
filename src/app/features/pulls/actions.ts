import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  invalidatePrLists,
  type MergeMethod,
  pullsKeys,
  toastFailure,
} from "@/app/features/pulls/hooks";
import { graphqlWrite } from "@/app/features/pulls/lib/graphqlWrite";
import type { MergeText } from "@/app/features/pulls/lib/mergeText";
import { evictETagsForRepo, getGitHubClient } from "@/app/lib/github/client";
import { useAuthStore } from "@/app/stores/auth";

// ─── What REST leaves out ──────────────────────────────────────────────────

export type LinkedIssue = {
  number: number;
  title: string;
  state: "OPEN" | "CLOSED";
  stateReason: string | null;
  /** `owner/repo`: a pull request can close an issue in another repository. */
  repository: string;
};

export type PrExtras = {
  nodeId: string;
  subscribed: boolean;
  canSubscribe: boolean;
  linkedIssues: LinkedIssue[];
  linkedIssueCount: number;
  /** GraphQL node ids of hidden reviews and review comments, with the reason. */
  hidden: Map<string, string>;
  /** What moved in force pushes and base changes, by timeline event node id. */
  refChanges: Map<string, RefChange>;
};

export type RefChange = { from: string | null; to: string | null };

type ExtrasPage = {
  repository: {
    pullRequest: {
      id: string;
      viewerSubscription: "SUBSCRIBED" | "UNSUBSCRIBED" | "IGNORED" | null;
      viewerCanSubscribe: boolean;
      closingIssuesReferences: {
        totalCount: number;
        nodes: (Omit<LinkedIssue, "repository"> & { repository: { nameWithOwner: string } })[];
      };
      reviews: MinimizedPage;
      reviewThreads: {
        pageInfo: PageInfo;
        nodes: { comments: { nodes: MinimizedNode[] } }[];
      };
      timelineItems: {
        nodes: {
          id: string;
          beforeCommit?: { oid: string } | null;
          afterCommit?: { oid: string } | null;
          previousRefName?: string;
          currentRefName?: string;
        }[];
      };
    } | null;
  } | null;
};
type PageInfo = { hasNextPage: boolean; endCursor: string | null };
type MinimizedNode = { id: string; isMinimized: boolean; minimizedReason: string | null };
type MinimizedPage = { pageInfo: PageInfo; nodes: MinimizedNode[] };

const EXTRAS_QUERY = `
  query($owner: String!, $repo: String!, $number: Int!, $reviews: String, $threads: String) {
    repository(owner: $owner, name: $repo) {
      pullRequest(number: $number) {
        id viewerSubscription viewerCanSubscribe
        closingIssuesReferences(first: 50) {
          totalCount
          nodes { number title state stateReason repository { nameWithOwner } }
        }
        reviews(first: 100, after: $reviews) {
          pageInfo { hasNextPage endCursor }
          nodes { id isMinimized minimizedReason }
        }
        reviewThreads(first: 100, after: $threads) {
          pageInfo { hasNextPage endCursor }
          nodes { comments(first: 50) { nodes { id isMinimized minimizedReason } } }
        }
        timelineItems(last: 100, itemTypes: [HEAD_REF_FORCE_PUSHED_EVENT, BASE_REF_CHANGED_EVENT]) {
          nodes {
            ... on HeadRefForcePushedEvent { id beforeCommit { oid } afterCommit { oid } }
            ... on BaseRefChangedEvent { id previousRefName currentRefName }
          }
        }
      }
    }
  }
`;

/** Subscription, linked issues, hidden reviews, and where branches moved. */
export function usePrExtras(owner: string, repo: string, number: number) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    queryKey: pullsKeys.extras(owner, repo, number),
    enabled: !!token && Number.isFinite(number),
    staleTime: 60_000,
    queryFn: async (): Promise<PrExtras> => {
      const hidden = new Map<string, string>();
      let reviews: string | null = null;
      let threads: string | null = null;
      for (;;) {
        const page: ExtrasPage = await getGitHubClient().graphql(EXTRAS_QUERY, {
          owner,
          repo,
          number,
          reviews,
          threads,
        });
        const pull = page.repository?.pullRequest;
        if (!pull) throw new Error("GitHub can't find this pull request.");
        for (const node of [
          ...pull.reviews.nodes,
          ...pull.reviewThreads.nodes.flatMap((thread) => thread.comments.nodes),
        ])
          if (node.isMinimized) hidden.set(node.id, node.minimizedReason ?? "");
        // A finished list keeps its last cursor, so it returns an empty page.
        reviews = pull.reviews.pageInfo.endCursor ?? reviews;
        threads = pull.reviewThreads.pageInfo.endCursor ?? threads;
        if (pull.reviews.pageInfo.hasNextPage || pull.reviewThreads.pageInfo.hasNextPage) continue;
        return {
          nodeId: pull.id,
          subscribed: pull.viewerSubscription === "SUBSCRIBED",
          canSubscribe: pull.viewerCanSubscribe,
          linkedIssues: pull.closingIssuesReferences.nodes.map((issue) => ({
            ...issue,
            repository: issue.repository.nameWithOwner,
          })),
          linkedIssueCount: pull.closingIssuesReferences.totalCount,
          hidden,
          refChanges: new Map(
            pull.timelineItems.nodes.map((node) => [
              node.id,
              {
                from: node.beforeCommit?.oid ?? node.previousRefName ?? null,
                to: node.afterCommit?.oid ?? node.currentRefName ?? null,
              },
            ]),
          ),
        };
      }
    },
  });
}

// ─── Merge commit text ─────────────────────────────────────────────────────

export type MergeDefaults = {
  method: MergeMethod;
  text: Record<"merge" | "squash", MergeText>;
};

/** The commit text GitHub would use, which already follows the repository's settings. */
export function useMergeDefaults(owner: string, repo: string, number: number, enabled: boolean) {
  return useQuery({
    queryKey: [...pullsKeys.mergeStatus(owner, repo, number), "text"],
    enabled,
    // Built from the commits and description, either of which may have changed.
    staleTime: 0,
    queryFn: async (): Promise<MergeDefaults> => {
      const res = await getGitHubClient().graphql<{
        repository: {
          viewerDefaultMergeMethod: "MERGE" | "SQUASH" | "REBASE";
          pullRequest: Record<
            "mergeTitle" | "mergeBody" | "squashTitle" | "squashBody",
            string | null
          >;
        };
      }>(
        `query($owner: String!, $repo: String!, $number: Int!) {
          repository(owner: $owner, name: $repo) {
            viewerDefaultMergeMethod
            pullRequest(number: $number) {
              mergeTitle: viewerMergeHeadlineText(mergeType: MERGE)
              mergeBody: viewerMergeBodyText(mergeType: MERGE)
              squashTitle: viewerMergeHeadlineText(mergeType: SQUASH)
              squashBody: viewerMergeBodyText(mergeType: SQUASH)
            }
          }
        }`,
        { owner, repo, number },
      );
      const pull = res.repository.pullRequest;
      return {
        method: res.repository.viewerDefaultMergeMethod.toLowerCase() as MergeMethod,
        text: {
          merge: { title: pull.mergeTitle ?? "", body: pull.mergeBody ?? "" },
          squash: { title: pull.squashTitle ?? "", body: pull.squashBody ?? "" },
        },
      };
    },
  });
}

// ─── Writes ────────────────────────────────────────────────────────────────

/** A write that changes the pull request itself: refetch what shows its state after it. */
function usePrWrite<Vars, Result>(
  owner: string,
  repo: string,
  number: number,
  write: (vars: Vars) => Promise<Result>,
  { failure, lists = false }: { failure?: string; lists?: boolean } = {},
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: write,
    onError: (error) => {
      if (failure) toastFailure(failure, error);
    },
    onSuccess: async () => {
      evictETagsForRepo(owner, repo);
      await Promise.all([
        ...[
          pullsKeys.detail(owner, repo, number),
          pullsKeys.mergeStatus(owner, repo, number),
          pullsKeys.timeline(owner, repo, number),
          pullsKeys.reviews(owner, repo, number),
        ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
        lists ? invalidatePrLists(queryClient, owner, repo) : undefined,
      ]);
    },
  });
}

/** Adds the pull request to its base branch's merge queue. */
export const useEnqueuePr = (owner: string, repo: string, number: number) =>
  usePrWrite(
    owner,
    repo,
    number,
    (vars: { pullRequestId: string; expectedHeadOid: string }) =>
      graphqlWrite(
        `mutation($id: ID!, $head: GitObjectID) {
          enqueuePullRequest(input: { pullRequestId: $id, expectedHeadOid: $head }) {
            mergeQueueEntry { id }
          }
        }`,
        { id: vars.pullRequestId, head: vars.expectedHeadOid },
      ),
    { failure: "Couldn't add this to the merge queue" },
  );

export const useDequeuePr = (owner: string, repo: string, number: number) =>
  usePrWrite(
    owner,
    repo,
    number,
    (vars: { pullRequestId: string }) =>
      graphqlWrite(
        `mutation($id: ID!) {
          dequeuePullRequest(input: { id: $id }) { mergeQueueEntry { id } }
        }`,
        { id: vars.pullRequestId },
      ),
    { failure: "Couldn't remove this from the merge queue" },
  );

/** Opens a pull request that undoes a merged one. Resolves to its number. */
export const useRevertPr = (owner: string, repo: string, number: number) =>
  usePrWrite(
    owner,
    repo,
    number,
    async (vars: { pullRequestId: string; title: string; body: string; draft: boolean }) => {
      const res = await graphqlWrite<{
        revertPullRequest: { revertPullRequest: { number: number } | null };
      }>(
        `mutation($id: ID!, $title: String, $body: String, $draft: Boolean) {
          revertPullRequest(input: {
            pullRequestId: $id, title: $title, body: $body, draft: $draft
          }) { revertPullRequest { number } }
        }`,
        { id: vars.pullRequestId, title: vars.title, body: vars.body, draft: vars.draft },
      );
      const created = res.revertPullRequest.revertPullRequest?.number;
      if (!created) throw new Error("GitHub didn't create the revert. Try again.");
      return created;
    },
    { lists: true },
  );

/** Withdraws a review's approval or change request. The dialog shows a failure. */
export const useDismissReview = (owner: string, repo: string, number: number) =>
  usePrWrite(
    owner,
    repo,
    number,
    (vars: { reviewNodeId: string; message: string }) =>
      graphqlWrite(
        `mutation($id: ID!, $message: String!) {
          dismissPullRequestReview(input: { pullRequestReviewId: $id, message: $message }) {
            pullRequestReview { id }
          }
        }`,
        { id: vars.reviewNodeId, message: vars.message },
      ),
    { lists: true },
  );

export type LockReason = "off-topic" | "too heated" | "resolved" | "spam";

export const useLockPr = (owner: string, repo: string, number: number) =>
  usePrWrite(owner, repo, number, async (vars: { locked: boolean; reason?: LockReason }) => {
    const client = getGitHubClient();
    const target = { owner, repo, issue_number: number };
    if (vars.locked)
      await client.request("PUT /repos/{owner}/{repo}/issues/{issue_number}/lock", {
        ...target,
        ...(vars.reason && { lock_reason: vars.reason }),
      });
    else await client.request("DELETE /repos/{owner}/{repo}/issues/{issue_number}/lock", target);
  });

export type HideReason =
  | "SPAM"
  | "ABUSE"
  | "OFF_TOPIC"
  | "OUTDATED"
  | "DUPLICATE"
  | "RESOLVED"
  | "LOW_QUALITY";

export const HIDE_REASONS: { id: HideReason; label: string }[] = [
  { id: "OUTDATED", label: "Outdated" },
  { id: "RESOLVED", label: "Resolved" },
  { id: "DUPLICATE", label: "Duplicate" },
  { id: "OFF_TOPIC", label: "Off topic" },
  { id: "LOW_QUALITY", label: "Low quality" },
  { id: "ABUSE", label: "Abuse" },
  { id: "SPAM", label: "Spam" },
];

/** Hides a comment or review for everyone (`reason`), or shows it again (null). */
export function useHideComment(owner: string, repo: string, number: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ nodeId, reason }: { nodeId: string; reason: HideReason | null }) =>
      reason
        ? graphqlWrite(
            `mutation($id: ID!, $reason: ReportedContentClassifiers!) {
              minimizeComment(input: { subjectId: $id, classifier: $reason }) { clientMutationId }
            }`,
            { id: nodeId, reason },
          )
        : graphqlWrite(
            `mutation($id: ID!) {
              unminimizeComment(input: { subjectId: $id }) { clientMutationId }
            }`,
            { id: nodeId },
          ),
    onError: (error, { reason }) =>
      toastFailure(reason ? "Couldn't hide the comment" : "Couldn't show the comment", error),
    onSuccess: async () => {
      evictETagsForRepo(owner, repo);
      await Promise.all(
        [
          pullsKeys.comments(owner, repo, number),
          pullsKeys.reviews(owner, repo, number),
          pullsKeys.extras(owner, repo, number),
        ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      );
    },
  });
}

export function useSetPrSubscription(owner: string, repo: string, number: number) {
  const queryClient = useQueryClient();
  const key = pullsKeys.extras(owner, repo, number);
  return useMutation({
    mutationFn: ({ nodeId, subscribed }: { nodeId: string; subscribed: boolean }) =>
      graphqlWrite(
        `mutation($id: ID!, $state: SubscriptionState!) {
          updateSubscription(input: { subscribableId: $id, state: $state }) {
            subscribable { viewerSubscription }
          }
        }`,
        { id: nodeId, state: subscribed ? "SUBSCRIBED" : "UNSUBSCRIBED" },
      ),
    onMutate: async ({ subscribed }) => {
      await queryClient.cancelQueries({ queryKey: key });
      const prev = queryClient.getQueryData<PrExtras>(key);
      if (prev) queryClient.setQueryData<PrExtras>(key, { ...prev, subscribed });
      return { prev };
    },
    onError: (error, { subscribed }, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(key, ctx.prev);
      toastFailure(subscribed ? "Couldn't subscribe" : "Couldn't unsubscribe", error);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  });
}
