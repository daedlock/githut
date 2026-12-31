import {
  infiniteQueryOptions,
  type QueryClient,
  queryOptions,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { z } from "zod";
import { getGitHubClient } from "@/app/lib/github/client";
import { errorStatus } from "@/app/lib/github/errors";
import { hasNextPage } from "@/app/lib/github/paginate";
import { useAuthStore } from "@/app/stores/auth";

const AssetSchema = z.object({
  id: z.number(),
  name: z.string(),
  label: z.string().nullish(),
  size: z.number(),
  download_count: z.number(),
  browser_download_url: z.string(),
  updated_at: z.string().optional(),
});

const ReleaseSchema = z.object({
  id: z.number(),
  tag_name: z.string(),
  target_commitish: z.string(),
  name: z.string().nullable(),
  body: z.string().nullish(),
  html_url: z.string(),
  draft: z.boolean(),
  prerelease: z.boolean(),
  created_at: z.string(),
  published_at: z.string().nullable(),
  author: z
    .object({
      login: z.string(),
      avatar_url: z.string(),
    })
    .nullable()
    .optional(),
  assets: z.array(AssetSchema).default([]),
});

export type Release = z.infer<typeof ReleaseSchema>;
export type ReleaseAsset = z.infer<typeof AssetSchema>;

const PER_PAGE = 20;

/** The newest few releases, drafts included for people who can see them. */
export const repoReleasesQueryOptions = (owner: string, repo: string) =>
  queryOptions({
    queryKey: ["repo-releases", owner, repo] as const,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Release[]> => {
      const client = getGitHubClient();
      const res = await client.request("GET /repos/{owner}/{repo}/releases", {
        owner,
        repo,
        per_page: 10,
      });
      return z.array(ReleaseSchema).parse(res.data);
    },
  });

export function useRepoReleases(owner: string, repo: string) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    ...repoReleasesQueryOptions(owner, repo),
    enabled: !!token && !!owner && !!repo,
  });
}

/**
 * The release GitHub calls latest: never a draft or prerelease, and not
 * always the newest (a maintainer can pick it). Null when there is none.
 */
export const latestReleaseQueryOptions = (owner: string, repo: string) =>
  queryOptions({
    queryKey: ["repo-latest-release", owner, repo] as const,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Release | null> => {
      try {
        const res = await getGitHubClient().request("GET /repos/{owner}/{repo}/releases/latest", {
          owner,
          repo,
        });
        return ReleaseSchema.parse(res.data);
      } catch (error) {
        if (errorStatus(error) === 404) return null;
        throw error;
      }
    },
  });

export function useLatestRelease(owner: string, repo: string) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    ...latestReleaseQueryOptions(owner, repo),
    enabled: !!token && !!owner && !!repo,
  });
}

type ReleasePage = { releases: Release[]; next: number | null };

export const releasePagesQueryOptions = (owner: string, repo: string) =>
  infiniteQueryOptions({
    queryKey: ["repo-release-pages", owner, repo] as const,
    staleTime: 60_000,
    initialPageParam: 1,
    getNextPageParam: (page: ReleasePage) => page.next,
    queryFn: async ({ pageParam, signal }): Promise<ReleasePage> => {
      const res = await getGitHubClient().request("GET /repos/{owner}/{repo}/releases", {
        owner,
        repo,
        per_page: PER_PAGE,
        page: pageParam,
        request: { signal },
      });
      return {
        releases: z.array(ReleaseSchema).parse(res.data),
        next: hasNextPage(res.headers.link) ? pageParam + 1 : null,
      };
    },
  });

export function useReleasePages(owner: string, repo: string) {
  const token = useAuthStore((s) => s.token);
  return useInfiniteQuery({
    ...releasePagesQueryOptions(owner, repo),
    enabled: !!token && !!owner && !!repo,
  });
}

async function fetchReleaseById(owner: string, repo: string, id: number, signal?: AbortSignal) {
  const res = await getGitHubClient().request("GET /repos/{owner}/{repo}/releases/{release_id}", {
    owner,
    repo,
    release_id: id,
    request: { signal },
  });
  return ReleaseSchema.parse(res.data);
}

/**
 * One release, by `id` when it is known: a tag can belong to a published
 * release and any number of drafts at once. By tag, GitHub only looks up
 * published ones, so a draft (visible to people with write access) is found in
 * the listing.
 */
export function useRelease(owner: string, repo: string, tag: string, id?: number) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    queryKey: ["repo-release", owner, repo, id ?? tag],
    enabled: !!token && !!owner && !!repo && !!tag,
    staleTime: 60_000,
    queryFn: async ({ signal }): Promise<Release> => {
      if (id) return fetchReleaseById(owner, repo, id, signal);
      const client = getGitHubClient();
      try {
        const res = await client.request("GET /repos/{owner}/{repo}/releases/tags/{tag}", {
          owner,
          repo,
          tag,
          request: { signal },
        });
        return ReleaseSchema.parse(res.data);
      } catch (error) {
        if (errorStatus(error) !== 404) throw error;
        const res = await client.request("GET /repos/{owner}/{repo}/releases", {
          owner,
          repo,
          per_page: 100,
          request: { signal },
        });
        const draft = z
          .array(ReleaseSchema)
          .parse(res.data)
          .find((release) => release.draft && release.tag_name === tag);
        if (draft) return draft;
        throw error;
      }
    },
  });
}

// ─── Changes ───────────────────────────────────────────────────────────────

function invalidateReleases(client: QueryClient, owner: string, repo: string) {
  for (const key of [
    "repo-releases",
    "repo-latest-release",
    "repo-release-pages",
    "repo-release",
    "repo-ref-counts",
    // Publishing creates the tag when it doesn't exist yet.
    "repo-tags",
    "repo-refs",
  ])
    void client.invalidateQueries({ queryKey: [key, owner, repo] });
}

export type ReleaseInput = {
  tag_name: string;
  /** Where a new tag is made; ignored for one that exists. */
  target_commitish?: string;
  name: string;
  body: string;
  draft: boolean;
  prerelease: boolean;
  /** Left out, GitHub keeps whichever release is the latest. */
  make_latest?: "true" | "false";
};

/** What an edit starts from, to notice when somebody else saves in between. */
export type ReleaseSnapshot = {
  tag: string;
  target: string;
  name: string;
  body: string;
  prerelease: boolean;
  draft: boolean;
};

export function releaseSnapshot(release: Release): ReleaseSnapshot {
  return {
    tag: release.tag_name,
    target: release.target_commitish,
    name: release.name ?? "",
    body: release.body ?? "",
    prerelease: release.prerelease,
    draft: release.draft,
  };
}

export function releaseChanged(before: ReleaseSnapshot, now: ReleaseSnapshot): boolean {
  return (Object.keys(now) as Array<keyof ReleaseSnapshot>).some((key) => before[key] !== now[key]);
}

type SaveRelease = {
  id?: number;
  input: ReleaseInput;
  /** The release as it was when the edit began. */
  original?: ReleaseSnapshot;
};

/** Creates a release, or saves the one with `id` unless it is no longer `original`. */
export async function saveRelease(
  owner: string,
  repo: string,
  { id, input, original }: SaveRelease,
): Promise<Release> {
  const client = getGitHubClient();
  if (!id) {
    const res = await client.request("POST /repos/{owner}/{repo}/releases", {
      owner,
      repo,
      ...input,
    });
    return ReleaseSchema.parse(res.data);
  }
  if (original) {
    const now = await fetchReleaseById(owner, repo, id).catch((error) => {
      if (errorStatus(error) === 404)
        throw new Error("This release was deleted while you were editing it.");
      throw error;
    });
    if (releaseChanged(original, releaseSnapshot(now)))
      throw new Error("Someone else changed this release after you began. Nothing was saved.");
  }
  const res = await client.request("PATCH /repos/{owner}/{repo}/releases/{release_id}", {
    owner,
    repo,
    release_id: id,
    ...input,
  });
  return ReleaseSchema.parse(res.data);
}

export function useSaveRelease(owner: string, repo: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: SaveRelease) => saveRelease(owner, repo, vars),
    onSettled: () => invalidateReleases(queryClient, owner, repo),
  });
}

export function useDeleteRelease(owner: string, repo: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) => {
      await getGitHubClient().request("DELETE /repos/{owner}/{repo}/releases/{release_id}", {
        owner,
        repo,
        release_id: id,
      });
    },
    onSettled: () => invalidateReleases(queryClient, owner, repo),
  });
}

/** GitHub's "What's changed" text for a tag. Saves nothing. */
export function useGenerateNotes(owner: string, repo: string) {
  return useMutation({
    mutationFn: async (vars: { tag_name: string; target_commitish?: string }) => {
      const res = await getGitHubClient().request(
        "POST /repos/{owner}/{repo}/releases/generate-notes",
        { owner, repo, ...vars },
      );
      return z.object({ name: z.string(), body: z.string() }).parse(res.data);
    },
  });
}
