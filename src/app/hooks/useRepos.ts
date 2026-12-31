import { queryOptions, useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { getGitHubClient } from "@/app/lib/github/client";
import { fetchAllPages } from "@/app/lib/github/paginate";
import { useAuthStore } from "@/app/stores/auth";
import type { RepoSummary } from "@/shared/types";

const GhRepoSchema = z.object({
  id: z.number(),
  name: z.string(),
  full_name: z.string(),
  private: z.boolean(),
  description: z.string().nullable(),
  language: z.string().nullable(),
  stargazers_count: z.number(),
  pushed_at: z.string(),
  owner: z.object({
    login: z.string(),
    avatar_url: z.string(),
    type: z.enum(["User", "Organization"]),
  }),
});
const GhReposSchema = z.array(GhRepoSchema);

function toSummary(r: z.infer<typeof GhRepoSchema>): RepoSummary {
  return {
    id: r.id,
    name: r.name,
    fullName: r.full_name,
    owner: { login: r.owner.login, avatarUrl: r.owner.avatar_url, type: r.owner.type },
    description: r.description,
    language: r.language,
    stars: r.stargazers_count,
    pushedAt: r.pushed_at,
    visibility: r.private ? "private" : "public",
  };
}

/** Every repository you can reach: your own, shared with you, and your organizations'. */
export const reposQueryOptions = () =>
  queryOptions({
    queryKey: ["repos", "me"] as const,
    staleTime: 5 * 60_000,
    queryFn: ({ signal }): Promise<RepoSummary[]> =>
      fetchAllPages(
        (page) =>
          getGitHubClient().request("GET /user/repos", {
            visibility: "all",
            affiliation: "owner,collaborator,organization_member",
            sort: "pushed",
            direction: "desc",
            per_page: 100,
            page,
            request: { signal },
          }),
        (data) => GhReposSchema.parse(data).map(toSummary),
      ),
  });

export function useRepos() {
  const token = useAuthStore((s) => s.token);
  return useQuery({ ...reposQueryOptions(), enabled: !!token });
}
