import { queryOptions, useQueries, useQuery } from "@tanstack/react-query";
import { pullsKeys } from "@/app/features/pulls/hooks";
import {
  type CheckBucket,
  type CheckSummary,
  checkRunBucket,
  statusBucket,
  summarizeStateCounts,
} from "@/app/features/pulls/lib/checkSummary";
import {
  aggregateReviews,
  type ReviewDecision,
  resolveReviewDecision,
} from "@/app/features/pulls/lib/reviewDecision";
import type { Review } from "@/app/features/pulls/schemas";
import { useLiveInterval } from "@/app/lib/freshness";
import { getGitHubClient } from "@/app/lib/github/client";
import { useAuthStore } from "@/app/stores/auth";

// ─── List-row details ──────────────────────────────────────────────────────
//
// Search rows carry no branches, checks, reviews or conflicts. One GraphQL
// query per page of rows fills them in; it costs one point however many rows
// it covers. Check names stay out of it: a page of large repositories can
// hold thousands, so a badge reads its own when its card opens.

export type PrRowMeta = {
  headRefName: string;
  baseRefName: string;
  reviewDecision: ReviewDecision;
  checks: CheckSummary;
  conflicting: boolean;
  /** GitHub hasn't worked out whether it merges cleanly yet. */
  mergeabilityUnknown: boolean;
};

type RawRowMeta = {
  headRefName: string;
  baseRefName: string;
  state: "OPEN" | "CLOSED" | "MERGED";
  mergeable: "MERGEABLE" | "CONFLICTING" | "UNKNOWN";
  reviewDecision: string | null;
  latestOpinionatedReviews: {
    nodes: ({ state: string; author: { login: string } | null } | null)[] | null;
  } | null;
  commits: {
    nodes:
      | ({
          commit: {
            statusCheckRollup: {
              contexts: {
                checkRunCountsByState: { state: string; count: number }[] | null;
                statusContextCountsByState: { state: string; count: number }[] | null;
              };
            } | null;
          };
        } | null)[]
      | null;
  };
};

const ROW_FIELDS = `
  fragment RowMeta on PullRequest {
    headRefName
    baseRefName
    state
    mergeable
    reviewDecision
    latestOpinionatedReviews(first: 20) { nodes { state author { login } } }
    commits(last: 1) {
      nodes {
        commit {
          statusCheckRollup {
            contexts(first: 1) {
              checkRunCountsByState { state count }
              statusContextCountsByState { state count }
            }
          }
        }
      }
    }
  }
`;

export function buildRowMetaQuery(numbers: readonly number[]): string {
  const rows = numbers.map((n) => `p${n}: pullRequest(number: ${n}) { ...RowMeta }`).join("\n");
  return `query($owner: String!, $repo: String!) {
    repository(owner: $owner, name: $repo) { ${rows} }
  }${ROW_FIELDS}`;
}

export function toRowMeta(raw: RawRowMeta): PrRowMeta {
  const contexts = raw.commits.nodes?.[0]?.commit.statusCheckRollup?.contexts;
  const opinions = (raw.latestOpinionatedReviews?.nodes ?? []).flatMap((review) =>
    review ? [{ state: review.state, user: review.author } as Review] : [],
  );
  return {
    headRefName: raw.headRefName,
    baseRefName: raw.baseRefName,
    reviewDecision: resolveReviewDecision(raw.reviewDecision, aggregateReviews(opinions)),
    checks: summarizeStateCounts(
      contexts?.checkRunCountsByState ?? [],
      contexts?.statusContextCountsByState ?? [],
    ),
    conflicting: raw.state === "OPEN" && raw.mergeable === "CONFLICTING",
    mergeabilityUnknown: raw.state === "OPEN" && raw.mergeable === "UNKNOWN",
  };
}

const rowMetaQueryOptions = (owner: string, repo: string, numbers: number[]) =>
  queryOptions({
    queryKey: [...pullsKeys.rowMeta(owner, repo), numbers.join(",")] as const,
    staleTime: 15_000,
    placeholderData: (previous: Map<number, PrRowMeta> | undefined) => previous,
    queryFn: async (): Promise<Map<number, PrRowMeta>> => {
      const data = (await getGitHubClient().graphql(buildRowMetaQuery(numbers), {
        owner,
        repo,
      })) as { repository: Record<string, RawRowMeta | null> | null };
      const out = new Map<number, PrRowMeta>();
      for (const number of numbers) {
        const raw = data.repository?.[`p${number}`];
        if (raw) out.set(number, toRowMeta(raw));
      }
      return out;
    },
  });

/** `pages`: the row numbers of each loaded page, so a batch is a page and stays cached. */
export function usePrRowMeta(owner: string, repo: string, pages: readonly number[][]) {
  const token = useAuthStore((s) => s.token);
  const live = useLiveInterval("graphql");
  const batches = pages.filter((page) => page.length > 0);
  return useQueries({
    queries: batches.map((numbers) => ({
      ...rowMetaQueryOptions(owner, repo, numbers),
      enabled: !!token && !!owner && !!repo,
      refetchInterval: (q: { state: { data?: Map<number, PrRowMeta> } }) => {
        const rows = [...(q.state.data?.values() ?? [])];
        return live(
          rows.some((row) => row.checks.pending > 0 || row.mergeabilityUnknown) && "changing",
          30_000,
        );
      },
    })),
    combine: mergeRowMeta,
  });
}

// Module-level, so TanStack only recombines when a batch's data changes.
function mergeRowMeta(results: { data?: Map<number, PrRowMeta> }[]): Map<number, PrRowMeta> {
  const merged = new Map<number, PrRowMeta>();
  for (const { data } of results) for (const [number, meta] of data ?? []) merged.set(number, meta);
  return merged;
}

// ─── The checks behind one badge ───────────────────────────────────────────

export type CheckContext = {
  name: string;
  bucket: CheckBucket;
  description: string | null;
  url: string | null;
};

type RawContext =
  | {
      __typename: "CheckRun";
      name: string;
      status: string;
      conclusion: string | null;
      detailsUrl: string | null;
      checkSuite: { workflowRun: { workflow: { name: string } } | null } | null;
    }
  | {
      __typename: "StatusContext";
      context: string;
      state: string;
      description: string | null;
      targetUrl: string | null;
    };

type RawContexts = {
  repository: {
    pullRequest: {
      commits: {
        nodes: {
          commit: {
            statusCheckRollup: {
              contexts: {
                pageInfo: { hasNextPage: boolean; endCursor: string | null };
                nodes: (RawContext | null)[];
              };
            } | null;
          };
        }[];
      };
    } | null;
  } | null;
};

const CHECK_CONTEXTS_QUERY = `
  query($owner: String!, $repo: String!, $number: Int!, $after: String) {
    repository(owner: $owner, name: $repo) {
      pullRequest(number: $number) {
        commits(last: 1) {
          nodes {
            commit {
              statusCheckRollup {
                contexts(first: 100, after: $after) {
                  pageInfo { hasNextPage endCursor }
                  nodes {
                    __typename
                    ... on CheckRun {
                      name
                      status
                      conclusion
                      detailsUrl
                      checkSuite { workflowRun { workflow { name } } }
                    }
                    ... on StatusContext { context state description targetUrl }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
`;

const BUCKET_ORDER: CheckBucket[] = ["failing", "cancelled", "pending", "passing", "skipped"];

export function toCheckContexts(nodes: (RawContext | null)[]): CheckContext[] {
  return nodes
    .flatMap((node): CheckContext[] => {
      if (!node) return [];
      if (node.__typename === "StatusContext")
        return [
          {
            name: node.context,
            bucket: statusBucket(node.state),
            description: node.description,
            url: node.targetUrl,
          },
        ];
      return [
        {
          name: node.name,
          bucket: checkRunBucket(node),
          description: node.checkSuite?.workflowRun?.workflow.name ?? null,
          url: node.detailsUrl,
        },
      ];
    })
    .sort((a, b) => BUCKET_ORDER.indexOf(a.bucket) - BUCKET_ORDER.indexOf(b.bucket));
}

/** Every check on a pull request's head commit, failures first. Read when a badge's card opens. */
export function usePrCheckContexts(owner: string, repo: string, number: number, enabled: boolean) {
  return useQuery({
    queryKey: pullsKeys.checkRollup(owner, repo, number),
    staleTime: 15_000,
    enabled,
    queryFn: async (): Promise<CheckContext[]> => {
      const nodes: (RawContext | null)[] = [];
      let after: string | null = null;
      do {
        const data = (await getGitHubClient().graphql(CHECK_CONTEXTS_QUERY, {
          owner,
          repo,
          number,
          after,
        })) as RawContexts;
        const contexts =
          data.repository?.pullRequest?.commits.nodes[0]?.commit.statusCheckRollup?.contexts;
        nodes.push(...(contexts?.nodes ?? []));
        after = contexts?.pageInfo.hasNextPage ? contexts.pageInfo.endCursor : null;
      } while (after);
      return toCheckContexts(nodes);
    },
  });
}
