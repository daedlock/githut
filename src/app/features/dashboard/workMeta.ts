import type { WorkMeta } from "@/app/features/dashboard/hooks";
import { toRowMeta } from "@/app/features/pulls/listMeta";
import { getGitHubClient } from "@/app/lib/github/client";

const QUERY = `query($ids: [ID!]!) {
  nodes(ids: $ids) {
    ... on PullRequest {
      id
      headRefName
      baseRefName
      state
      mergeable
      reviewDecision
      latestOpinionatedReviews(first: 20) { nodes { state author { login } } }
      reviewRequests(first: 20) {
        nodes { requestedReviewer { __typename ... on User { isViewer } ... on Team { name } } }
      }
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
  }
}`;

type Reviewer = { __typename: string; isViewer?: boolean; name?: string } | null;
export type RawWorkPr = Parameters<typeof toRowMeta>[0] & {
  id: string;
  reviewRequests: { nodes: ({ requestedReviewer: Reviewer } | null)[] | null } | null;
};

/** The teams a review was asked of, unless you were also asked by name. */
export function requestedTeams(raw: RawWorkPr): string[] {
  const reviewers = (raw.reviewRequests?.nodes ?? []).map((node) => node?.requestedReviewer);
  if (reviewers.some((reviewer) => reviewer?.isViewer)) return [];
  return reviewers.flatMap((reviewer) =>
    reviewer?.__typename === "Team" && reviewer.name ? [reviewer.name] : [],
  );
}

export function toWorkMeta(nodes: readonly (RawWorkPr | null)[]): Map<string, WorkMeta> {
  const rows = new Map<string, WorkMeta>();
  for (const raw of nodes)
    if (raw?.id) rows.set(raw.id, { ...toRowMeta(raw), teams: requestedTeams(raw) });
  return rows;
}

// A plain request keeps the readable rows when one organization blocks the app;
// `client.graphql` would throw them all away.
export async function fetchWorkMeta(ids: string[]): Promise<Map<string, WorkMeta>> {
  const res = await getGitHubClient().request("POST /graphql", {
    query: QUERY,
    variables: { ids },
  });
  const body = res.data as {
    data?: { nodes: (RawWorkPr | null)[] } | null;
    errors?: { message: string }[];
  };
  if (!body.data?.nodes) throw new Error(body.errors?.[0]?.message ?? "Couldn't load checks.");
  return toWorkMeta(body.data.nodes);
}
