import { queryOptions, useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { getGitHubClient } from "@/app/lib/github/client";
import { base64ToBytes, decodeFile, fetchBlobBytes } from "@/app/lib/github/fileBytes";
import { useAuthStore } from "@/app/stores/auth";

const ReadmeSchema = z.object({
  path: z.string(),
  sha: z.string(),
  encoding: z.string().optional(),
  content: z.string().optional(),
});

const ContentEntrySchema = z.object({
  type: z.string(),
  name: z.string(),
  path: z.string(),
});

export type ReadmePayload = {
  path: string;
  content: string;
};

type GitHubClient = ReturnType<typeof getGitHubClient>;

/** GitHub leaves the content out past 1 MB; the blob still has it. */
async function readmeText(
  owner: string,
  repo: string,
  data: unknown,
): Promise<ReadmePayload | null> {
  const { path, sha, encoding, content } = ReadmeSchema.parse(data);
  const bytes =
    encoding === "base64" ? base64ToBytes(content ?? "") : await fetchBlobBytes(owner, repo, sha);
  const decoded = decodeFile(bytes);
  return decoded.binary ? null : { path, content: decoded.text };
}

async function fetchOrgReadme(
  client: GitHubClient,
  owner: string,
  repo: string,
  ref: string | undefined,
  dir: string,
): Promise<ReadmePayload | null> {
  try {
    const root = await client.request("GET /repos/{owner}/{repo}/contents/{path}", {
      owner,
      repo,
      path: dir,
      ...(ref ? { ref } : {}),
    });
    if (!Array.isArray(root.data)) return null;

    const entries = z.array(ContentEntrySchema).parse(root.data);
    const orgReadme = entries.find(
      (entry) => entry.type === "file" && entry.name.toLowerCase() === "readme.org",
    );
    if (!orgReadme) return null;

    const file = await client.request("GET /repos/{owner}/{repo}/contents/{path}", {
      owner,
      repo,
      path: orgReadme.path,
      ...(ref ? { ref } : {}),
    });
    if (Array.isArray(file.data)) return null;

    return readmeText(owner, repo, file.data);
  } catch (err) {
    if ((err as { status?: number }).status === 404) return null;
    throw err;
  }
}

export const repoReadmeQueryOptions = (owner: string, repo: string, ref?: string, dir = "") =>
  queryOptions({
    queryKey: ["repo-readme", owner, repo, ref ?? "default", dir] as const,
    staleTime: 60_000,
    retry: false,
    queryFn: async (): Promise<ReadmePayload | null> => {
      const client = getGitHubClient();
      try {
        const res = await client.request("GET /repos/{owner}/{repo}/readme/{dir}", {
          owner,
          repo,
          dir,
          ...(ref ? { ref } : {}),
        });
        return await readmeText(owner, repo, res.data);
      } catch (err) {
        if ((err as { status?: number }).status === 404) {
          // GitHub's README endpoint handles most markup variants, but this
          // keeps README.org working even if the endpoint declines to resolve it.
          return fetchOrgReadme(client, owner, repo, ref, dir);
        }
        throw err;
      }
    },
  });

export function useRepoReadme(
  owner: string,
  repo: string,
  ref?: string,
  options?: { enabled?: boolean; dir?: string },
) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    ...repoReadmeQueryOptions(owner, repo, ref, options?.dir),
    enabled: !!token && !!owner && !!repo && (options?.enabled ?? true),
  });
}
