import { queryOptions, useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { getGitHubClient } from "@/app/lib/github/client";
import { useAuthStore } from "@/app/stores/auth";

const ContentEntrySchema = z.object({
  type: z.enum(["file", "dir", "symlink", "submodule"]),
  name: z.string(),
  path: z.string(),
  sha: z.string(),
  size: z.number(),
  html_url: z.string().nullable(),
  download_url: z.string().nullable(),
});

export type ContentEntry = z.infer<typeof ContentEntrySchema>;

const DirContentsSchema = z.array(ContentEntrySchema);

/** The contents API stops here without saying so. */
export const DIRECTORY_LIMIT = 1_000;

const TreeSchema = z.object({
  tree: z.array(
    z.object({
      path: z.string(),
      type: z.string(),
      mode: z.string(),
      sha: z.string(),
      size: z.number().optional(),
    }),
  ),
});

/** The rest of a directory too big for the contents API, from Git's own listing. */
async function listWholeDirectory(
  owner: string,
  repo: string,
  path: string,
  ref: string | undefined,
): Promise<ContentEntry[]> {
  const res = await getGitHubClient().request("GET /repos/{owner}/{repo}/git/trees/{tree_sha}", {
    owner,
    repo,
    tree_sha: path ? `${ref ?? "HEAD"}:${path}` : (ref ?? "HEAD"),
  });
  return TreeSchema.parse(res.data).tree.map((entry) => ({
    type:
      entry.type === "tree"
        ? "dir"
        : entry.type === "commit"
          ? "submodule"
          : entry.mode === "120000"
            ? "symlink"
            : "file",
    name: entry.path,
    path: path ? `${path}/${entry.path}` : entry.path,
    sha: entry.sha,
    size: entry.size ?? 0,
    html_url: null,
    download_url: null,
  }));
}

export const repoContentsQueryOptions = (owner: string, repo: string, path = "", ref?: string) =>
  queryOptions({
    queryKey: ["repo-contents", owner, repo, path, ref ?? "default"] as const,
    staleTime: 60_000,
    queryFn: async (): Promise<ContentEntry[]> => {
      const client = getGitHubClient();
      const res = await client.request("GET /repos/{owner}/{repo}/contents/{path}", {
        owner,
        repo,
        path,
        ...(ref ? { ref } : {}),
      });
      const data = Array.isArray(res.data) ? res.data : [res.data];
      const entries = DirContentsSchema.parse(data).map((entry) =>
        // Listings call a submodule a file; only its missing download gives it away.
        entry.type === "file" && !entry.download_url
          ? { ...entry, type: "submodule" as const }
          : entry,
      );
      if (entries.length < DIRECTORY_LIMIT) return entries;
      return listWholeDirectory(owner, repo, path, ref).catch(() => entries);
    },
  });

export function useRepoContents(
  owner: string,
  repo: string,
  path = "",
  ref?: string,
  options?: { enabled?: boolean },
) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    ...repoContentsQueryOptions(owner, repo, path, ref),
    enabled: !!token && !!owner && !!repo && (options?.enabled ?? true),
  });
}
