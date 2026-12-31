import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { z } from "zod";
import { invalidatePrLists, PrCommitSchema } from "@/app/features/pulls/hooks";
import type { CompareHead } from "@/app/features/pulls/lib/compareRange";
import { formatHead } from "@/app/features/pulls/lib/compareRange";
import {
  type RepoTeam,
  setAssignees,
  setLabels,
  setMilestone,
  setReviewers,
} from "@/app/features/pulls/pickers";
import { PrFileSchema } from "@/app/features/pulls/schemas";
import { assertCanMutate } from "@/app/lib/connectivity";
import { getGitHubClient } from "@/app/lib/github/client";
import { describeError } from "@/app/lib/github/errors";
import { useAuthStore } from "@/app/stores/auth";
import { clearSentDraft, type SentDraft } from "@/app/stores/drafts";

const useToken = () => useAuthStore((s) => s.token);

// ─── Comparison ────────────────────────────────────────────────────────────

const ComparisonSchema = z.object({
  status: z.enum(["ahead", "behind", "diverged", "identical"]),
  ahead_by: z.number(),
  behind_by: z.number(),
  total_commits: z.number(),
  merge_base_commit: z.object({ sha: z.string() }),
  commits: z.array(PrCommitSchema),
  files: z.array(PrFileSchema).default([]),
});
export type BranchComparison = z.infer<typeof ComparisonSchema>;

/** Enough to read; a longer list says how much of it is shown. */
const COMMIT_PAGES = 5;

/** Both sides are branches here, so unlike a comparison of commits it can go stale. */
export function useBranchComparison(
  owner: string,
  repo: string,
  base: string | undefined,
  head: CompareHead | undefined,
) {
  const basehead = base && head && `${base}...${formatHead(head)}`;
  return useQuery({
    queryKey: ["pulls", "compare-branches", owner, repo, basehead],
    enabled: !!useToken() && !!basehead,
    staleTime: 30_000,
    queryFn: async ({ signal }): Promise<BranchComparison> => {
      const load = async (page: number) => {
        const res = await getGitHubClient().request(
          "GET /repos/{owner}/{repo}/compare/{basehead}",
          { owner, repo, basehead: basehead ?? "", per_page: 100, page, request: { signal } },
        );
        return ComparisonSchema.parse(res.data);
      };
      const first = await load(1);
      const pages = Math.min(COMMIT_PAGES, Math.ceil(first.total_commits / 100));
      const rest = await Promise.all(
        Array.from({ length: Math.max(0, pages - 1) }, (_, i) => load(i + 2)),
      );
      // Only the first page has the files.
      return { ...first, commits: [first, ...rest].flatMap((page) => page.commits) };
    },
  });
}

// ─── What the page needs to know about the repository ──────────────────────

type SetupResponse = {
  repository: {
    pullRequestTemplates: { filename: string; body: string | null }[] | null;
    forks: { nodes: { name: string; owner: { login: string } }[] };
  };
};
export type PrTemplate = { name: string; body: string };
export type HeadRepo = { owner: string; name: string };

/** Pull request templates, from wherever GitHub accepts them, and the forks you can push to. */
export function useCompareSetup(owner: string, repo: string) {
  return useQuery({
    queryKey: ["pulls", "compare-setup", owner, repo],
    enabled: !!useToken(),
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<{ templates: PrTemplate[]; forks: HeadRepo[] }> => {
      const { repository } = await getGitHubClient().graphql<SetupResponse>(
        `query($owner: String!, $repo: String!) {
          repository(owner: $owner, name: $repo) {
            pullRequestTemplates { filename body }
            forks(first: 30, affiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER], orderBy: {field: PUSHED_AT, direction: DESC}) {
              nodes { name owner { login } }
            }
          }
        }`,
        { owner, repo },
      );
      return {
        templates: (repository.pullRequestTemplates ?? []).map((t) => ({
          name: t.filename.replace(/^.*\//, "").replace(/\.\w+$/, ""),
          body: (t.body ?? "").trim(),
        })),
        forks: repository.forks.nodes.map((f) => ({ owner: f.owner.login, name: f.name })),
      };
    },
  });
}

const OpenPullsSchema = z.array(
  z.object({ number: z.number(), title: z.string(), base: z.object({ ref: z.string() }) }),
);

/** Open pull requests that already merge this branch somewhere. */
export function useOpenPullsFrom(owner: string, repo: string, head: CompareHead | undefined) {
  const label = head && `${head.owner ?? owner}:${head.ref}`;
  return useQuery({
    queryKey: ["pulls", "open-from", owner, repo, label],
    enabled: !!useToken() && !!label,
    staleTime: 15_000,
    queryFn: async () => {
      const res = await getGitHubClient().request("GET /repos/{owner}/{repo}/pulls", {
        owner,
        repo,
        state: "open",
        head: label,
        per_page: 20,
      });
      return OpenPullsSchema.parse(res.data);
    },
  });
}

// ─── Creating ──────────────────────────────────────────────────────────────

export type NewPull = {
  title: string;
  body: string;
  base: string;
  head: CompareHead;
  draft: boolean;
  maintainerCanModify: boolean;
  reviewers: string[];
  teams: RepoTeam[];
  assignees: string[];
  labels: string[];
  milestone: number | null;
  sent: SentDraft;
};

const CreatedSchema = z.object({ number: z.number(), node_id: z.string() });

/** The create request's own fields. */
export function createPullBody(owner: string, pull: NewPull) {
  const { head } = pull;
  const sameOwner = !head.owner || head.owner.toLowerCase() === owner.toLowerCase();
  return {
    title: pull.title.trim(),
    body: pull.body.trim(),
    base: pull.base,
    head: sameOwner ? head.ref : `${head.owner}:${head.ref}`,
    // Two repositories of one owner: the owner alone doesn't say which.
    ...(sameOwner && head.repo && { head_repo: head.repo }),
    draft: pull.draft,
    ...(!sameOwner && { maintainer_can_modify: pull.maintainerCanModify }),
  };
}

/**
 * Creates the pull request, then adds what GitHub only takes once it exists.
 * It exists whatever happens to those, so they are reported and never thrown.
 */
export function useCreatePull(owner: string, repo: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (pull: NewPull): Promise<{ number: number; failures: string[] }> => {
      assertCanMutate();
      const res = await getGitHubClient().request("POST /repos/{owner}/{repo}/pulls", {
        owner,
        repo,
        ...createPullBody(owner, pull),
      });
      const created = CreatedSchema.parse(res.data);
      clearSentDraft(pull.sent);
      const { number } = created;
      const { reviewers, teams, assignees, labels, milestone } = pull;
      const extras: [boolean, string, () => Promise<unknown>][] = [
        [
          reviewers.length + teams.length > 0,
          "The review requests weren't sent.",
          () =>
            setReviewers(
              owner,
              repo,
              { number, nodeId: created.node_id },
              { add: reviewers, remove: [], addTeams: teams },
            ),
        ],
        [
          assignees.length > 0,
          "Nobody was assigned.",
          () => setAssignees(owner, repo, number, { add: assignees, remove: [] }),
        ],
        [
          labels.length > 0,
          "The labels weren't added.",
          () => setLabels(owner, repo, number, { add: labels, remove: [] }),
        ],
        [
          milestone !== null,
          "The milestone wasn't set.",
          () => setMilestone(owner, repo, number, milestone),
        ],
      ];
      const failures: string[] = [];
      for (const [wanted, failed, run] of extras) {
        if (!wanted) continue;
        try {
          await run();
        } catch (error) {
          failures.push(`${failed} ${describeError(error)}`);
        }
      }
      return { number, failures };
    },
    onSuccess: ({ number, failures }) => {
      if (failures.length)
        toast.error(`#${number} was created, but not everything was added`, {
          description: failures.join(" "),
        });
      void invalidatePrLists(queryClient, owner, repo);
      void queryClient.invalidateQueries({ queryKey: ["pulls", "recent-push", owner, repo] });
      // Not refetched now: the form would give way to the new pull request
      // before it could take you there.
      void queryClient.invalidateQueries({
        queryKey: ["pulls", "open-from", owner, repo],
        refetchType: "none",
      });
    },
  });
}
