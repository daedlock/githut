import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { evictETagsForRepo, getGitHubClient } from "@/app/lib/github/client";
import { errorStatus } from "@/app/lib/github/errors";
import { fetchAllPages } from "@/app/lib/github/paginate";
import { useAuthStore } from "@/app/stores/auth";

// What surrounds a commit: the pull request it came from, whether it reached
// the default branch, and the comments left on it.

const PullSchema = z.object({
  number: z.number(),
  title: z.string(),
  state: z.string(),
  merged_at: z.string().nullable(),
  base: z.object({ repo: z.object({ full_name: z.string() }) }),
});

export type CommitPull = z.infer<typeof PullSchema>;

export function useCommitPulls(owner: string, repo: string, sha: string | undefined) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    queryKey: ["commit-pulls", owner, repo, sha],
    enabled: !!token && !!sha,
    staleTime: 60_000,
    queryFn: async ({ signal }): Promise<CommitPull[]> => {
      const res = await getGitHubClient().request(
        "GET /repos/{owner}/{repo}/commits/{commit_sha}/pulls",
        { owner, repo, commit_sha: sha ?? "", request: { signal } },
      );
      return z.array(PullSchema).parse(res.data);
    },
  });
}

/**
 * Whether `branch` contains the commit, and the branches it is the tip of.
 * Listing every branch and tag that contains a commit has no API.
 */
export function useCommitBranches(
  owner: string,
  repo: string,
  sha: string | undefined,
  branch: string | undefined,
) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    queryKey: ["commit-branches", owner, repo, sha, branch],
    enabled: !!token && !!sha && !!branch,
    staleTime: 60_000,
    queryFn: async ({ signal }) => {
      const client = getGitHubClient();
      const [status, heads] = await Promise.all([
        client
          .request("GET /repos/{owner}/{repo}/compare/{basehead}", {
            owner,
            repo,
            basehead: `${branch}...${sha}`,
            per_page: 1,
            request: { signal },
          })
          .then((res) => res.data.status)
          .catch((error) => {
            // No history in common.
            if (errorStatus(error) === 404) return "diverged";
            throw error;
          }),
        client.request("GET /repos/{owner}/{repo}/commits/{commit_sha}/branches-where-head", {
          owner,
          repo,
          commit_sha: sha ?? "",
          request: { signal },
        }),
      ]);
      return {
        onDefault: status === "behind" || status === "identical",
        heads: heads.data.map((head) => head.name),
      };
    },
  });
}

const CommentSchema = z.object({
  id: z.number(),
  body: z.string(),
  created_at: z.string(),
  html_url: z.string(),
  path: z.string().nullable(),
  line: z.number().nullable(),
  user: z.object({ login: z.string(), avatar_url: z.string() }).nullable(),
});

export type CommitComment = z.infer<typeof CommentSchema>;

const commentsKey = (owner: string, repo: string, sha: string) =>
  ["commit-comments", owner, repo, sha] as const;

export function useCommitComments(owner: string, repo: string, sha: string | undefined) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    queryKey: commentsKey(owner, repo, sha ?? ""),
    enabled: !!token && !!sha,
    staleTime: 30_000,
    queryFn: ({ signal }): Promise<CommitComment[]> =>
      fetchAllPages(
        (page) =>
          getGitHubClient().request("GET /repos/{owner}/{repo}/commits/{commit_sha}/comments", {
            owner,
            repo,
            commit_sha: sha ?? "",
            per_page: 100,
            page,
            request: { signal },
          }),
        (data) => z.array(CommentSchema).parse(data),
      ),
  });
}

export function useAddCommitComment(owner: string, repo: string, sha: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (body: string) => {
      const res = await getGitHubClient().request(
        "POST /repos/{owner}/{repo}/commits/{commit_sha}/comments",
        { owner, repo, commit_sha: sha, body },
      );
      return CommentSchema.parse(res.data);
    },
    onSuccess: (comment) =>
      client.setQueryData<CommitComment[]>(commentsKey(owner, repo, sha), (prev) =>
        prev ? [...prev, comment] : [comment],
      ),
    onSettled: () => client.invalidateQueries({ queryKey: commentsKey(owner, repo, sha) }),
  });
}

export function useDeleteCommitComment(owner: string, repo: string, sha: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) => {
      await getGitHubClient().request("DELETE /repos/{owner}/{repo}/comments/{comment_id}", {
        owner,
        repo,
        comment_id: id,
      });
      evictETagsForRepo(owner, repo);
    },
    onSuccess: (_, id) =>
      client.setQueryData<CommitComment[]>(commentsKey(owner, repo, sha), (prev) =>
        prev?.filter((comment) => comment.id !== id),
      ),
    onSettled: () => client.invalidateQueries({ queryKey: commentsKey(owner, repo, sha) }),
  });
}
