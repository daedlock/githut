import { queryOptions, useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { getGitHubClient } from "@/app/lib/github/client";
import { useAuthStore } from "@/app/stores/auth";

const TreeSchema = z.object({
  truncated: z.boolean(),
  tree: z.array(z.object({ path: z.string(), type: z.enum(["blob", "tree", "commit"]) })),
});

export type TreeEntry = z.infer<typeof TreeSchema>["tree"][number];
export type RepoTree = { entries: TreeEntry[]; truncated: boolean };

export const repoTreeQueryOptions = (owner: string, repo: string, ref: string) =>
  queryOptions({
    queryKey: ["repo-tree", owner, repo, ref] as const,
    staleTime: 5 * 60_000,
    gcTime: 10 * 60_000,
    queryFn: async ({ signal }): Promise<RepoTree> => {
      const res = await getGitHubClient().request(
        "GET /repos/{owner}/{repo}/git/trees/{tree_sha}",
        { owner, repo, tree_sha: ref, recursive: "1", request: { signal } },
      );
      const { tree, truncated } = TreeSchema.parse(res.data);
      return { entries: tree, truncated };
    },
  });

/** Every path in the repository at `ref`, in one request. */
export function useRepoTree(
  owner: string,
  repo: string,
  ref: string | undefined,
  enabled: boolean,
) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    ...repoTreeQueryOptions(owner, repo, ref ?? ""),
    enabled: !!token && !!ref && enabled,
  });
}
