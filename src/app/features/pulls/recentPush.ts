import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { useMe } from "@/app/hooks/useMe";
import { getGitHubClient } from "@/app/lib/github/client";
import { useAuthStore } from "@/app/stores/auth";

// ─── Branches you just pushed ──────────────────────────────────────────────
//
// The list offers a pull request for them, as GitHub does.

const ActivitySchema = z.array(
  z.object({
    activity_type: z.string(),
    ref: z.string(),
    after: z.string(),
    timestamp: z.string(),
  }),
);
export type RepoActivity = z.infer<typeof ActivitySchema>[number];
export type RecentPush = { branch: string; sha: string; at: string };

const PUSHES = new Set(["push", "force_push", "branch_creation"]);
const MAX_AGE = 24 * 60 * 60_000;
const HEADS = "refs/heads/";

/** The latest push per branch, newest first, without the default branch or deleted ones. */
export function recentPushes(
  activity: readonly RepoActivity[],
  defaultBranch: string,
  now = Date.now(),
): RecentPush[] {
  const seen = new Set<string>([defaultBranch]);
  const out: RecentPush[] = [];
  for (const { activity_type, ref, after, timestamp } of activity) {
    if (!ref.startsWith(HEADS) || now - Date.parse(timestamp) > MAX_AGE) continue;
    const branch = ref.slice(HEADS.length);
    if (seen.has(branch)) continue;
    seen.add(branch);
    if (PUSHES.has(activity_type)) out.push({ branch, sha: after, at: timestamp });
  }
  return out;
}

/** How many candidates to look up; the banner shows the first without a pull request. */
const CANDIDATES = 5;

/** Your latest pushed branch that has no pull request yet. */
export function useRecentPush(owner: string, repo: string, defaultBranch: string | undefined) {
  const token = useAuthStore((s) => s.token);
  const { data: me } = useMe();
  return useQuery({
    queryKey: ["pulls", "recent-push", owner, repo, me?.login] as const,
    enabled: !!token && !!me && !!defaultBranch,
    staleTime: 60_000,
    // An offer, not content: without it the list is still complete.
    retry: false,
    queryFn: async (): Promise<RecentPush | null> => {
      const client = getGitHubClient();
      const res = await client.request("GET /repos/{owner}/{repo}/activity", {
        owner,
        repo,
        actor: me?.login,
        time_period: "day",
        per_page: 50,
      });
      const pushes = recentPushes(ActivitySchema.parse(res.data), defaultBranch ?? "").slice(
        0,
        CANDIDATES,
      );
      if (!pushes.length) return null;
      const vars = pushes.map((_, i) => `$r${i}: String!`).join(", ");
      const data = (await client.graphql(
        `query($owner: String!, $repo: String!, ${vars}) {
          repository(owner: $owner, name: $repo) {
            ${pushes
              .map(
                (_, i) =>
                  `r${i}: ref(qualifiedName: $r${i}) { associatedPullRequests(states: [OPEN, MERGED]) { totalCount } }`,
              )
              .join("\n")}
          }
        }`,
        {
          owner,
          repo,
          ...Object.fromEntries(pushes.map((push, i) => [`r${i}`, HEADS + push.branch])),
        },
      )) as {
        repository: Record<string, { associatedPullRequests: { totalCount: number } } | null>;
      };
      return (
        pushes.find((_, i) => data.repository[`r${i}`]?.associatedPullRequests.totalCount === 0) ??
        null
      );
    },
  });
}

const dismissedKey = (owner: string, repo: string) => `githut:push-banner:${owner}/${repo}`;

export function dismissedPush(owner: string, repo: string): string | null {
  try {
    return localStorage.getItem(dismissedKey(owner, repo));
  } catch {
    return null;
  }
}

/** Remembers the commit, so the next push to the branch offers it again. */
export function dismissPush(owner: string, repo: string, sha: string) {
  try {
    localStorage.setItem(dismissedKey(owner, repo), sha);
  } catch {
    // Private windows: it comes back on the next visit.
  }
}
