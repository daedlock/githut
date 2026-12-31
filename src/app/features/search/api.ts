import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { parseWorkPage } from "@/app/features/dashboard/hooks";
import { getGitHubClient } from "@/app/lib/github/client";
import { useAuthStore } from "@/app/stores/auth";
import { apiQuery, PAGE_SIZE, type SearchType } from "./query";

const Repository = z.object({
  id: z.number(),
  full_name: z.string(),
  private: z.boolean(),
  archived: z.boolean().default(false),
  fork: z.boolean().default(false),
  description: z.string().nullable(),
  language: z.string().nullable(),
  stargazers_count: z.number(),
  forks_count: z.number(),
  pushed_at: z.string().nullable(),
  topics: z.array(z.string()).default([]),
});

const Code = z.object({
  sha: z.string(),
  path: z.string(),
  repository: z.object({ full_name: z.string() }),
  text_matches: z
    .array(
      z.object({
        property: z.string().nullish(),
        fragment: z.string(),
        matches: z.array(z.object({ indices: z.array(z.number()).optional() })),
      }),
    )
    .default([]),
});

const User = z.object({
  id: z.number(),
  node_id: z.string(),
  login: z.string(),
  avatar_url: z.string(),
  type: z.string(),
});

const Commit = z.object({
  sha: z.string(),
  commit: z.object({
    message: z.string(),
    author: z.object({ name: z.string(), date: z.string() }),
  }),
  author: z.object({ login: z.string(), avatar_url: z.string() }).nullable(),
  repository: z.object({ full_name: z.string() }),
});

const Topic = z.object({
  name: z.string(),
  display_name: z.string().nullable(),
  short_description: z.string().nullable(),
  featured: z.boolean().default(false),
});

export type RepositoryHit = z.infer<typeof Repository>;
export type CodeHit = z.infer<typeof Code>;
export type UserHit = z.infer<typeof User>;
export type CommitHit = z.infer<typeof Commit>;
export type TopicHit = z.infer<typeof Topic>;

const ENDPOINTS = {
  repositories: "repositories",
  code: "code",
  issues: "issues",
  pulls: "issues",
  users: "users",
  commits: "commits",
  topics: "topics",
} as const satisfies Record<SearchType, string>;

const page = <T extends z.ZodType>(item: T) =>
  z.object({
    total_count: z.number(),
    incomplete_results: z.boolean(),
    items: z.array(item),
  });

function parse(type: SearchType, data: unknown) {
  switch (type) {
    case "issues":
    case "pulls":
      return { type, ...parseWorkPage(data) };
    case "repositories":
      return { type, ...rows(page(Repository).parse(data)) };
    case "code":
      return { type, ...rows(page(Code).parse(data)) };
    case "users":
      return { type, ...rows(page(User).parse(data)) };
    case "commits":
      return { type, ...rows(page(Commit).parse(data)) };
    case "topics":
      return { type, ...rows(page(Topic).parse(data)) };
  }
}

const rows = <T>(data: { total_count: number; incomplete_results: boolean; items: T[] }) => ({
  total: data.total_count,
  incomplete: data.incomplete_results,
  items: data.items,
});

export type SearchResults = ReturnType<typeof parse>;

export type SearchRequest = { type: SearchType; q: string; sort?: string; page: number };

/** Runs once per submitted search: GitHub allows 30 a minute, 10 for code. */
export function useSearchResults({ type, q, sort, page: number }: SearchRequest) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    queryKey: ["search", type, q, sort ?? "", number] as const,
    enabled: !!token && !!q,
    staleTime: 60_000,
    retry: false,
    // Paging keeps the old page up; another kind of result starts clean.
    placeholderData: (previous: SearchResults | undefined, query) =>
      query?.queryKey[1] === type && query.queryKey[2] === q ? previous : undefined,
    queryFn: async ({ signal }): Promise<SearchResults> => {
      const at = sort?.lastIndexOf("-") ?? -1;
      const res = await getGitHubClient().request(`GET /search/${ENDPOINTS[type]}`, {
        q: apiQuery(type, q),
        ...(sort && at > 0 && { sort: sort.slice(0, at), order: sort.slice(at + 1) }),
        ...((type === "issues" || type === "pulls") && { advanced_search: "true" }),
        per_page: PAGE_SIZE,
        page: number,
        ...(type === "code" && {
          headers: { accept: "application/vnd.github.text-match+json" },
        }),
        request: { signal },
      });
      return parse(type, res.data);
    },
  });
}

/** How many results the other kinds have. One GraphQL query, outside the search limit. */
export function useSearchCounts(q: string): Partial<Record<SearchType, number>> | undefined {
  const token = useAuthStore((s) => s.token);
  const counts = useQuery({
    queryKey: ["search", "counts", q] as const,
    enabled: !!token && !!q,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
    retry: false,
    queryFn: async () => {
      const res = await getGitHubClient().request("POST /graphql", {
        query: `query($repositories: String!, $issues: String!, $pulls: String!, $users: String!) {
          repositories: search(type: REPOSITORY, query: $repositories, first: 0) { repositoryCount }
          issues: search(type: ISSUE_ADVANCED, query: $issues, first: 0) { issueCount }
          pulls: search(type: ISSUE_ADVANCED, query: $pulls, first: 0) { issueCount }
          users: search(type: USER, query: $users, first: 0) { userCount }
        }`,
        variables: {
          repositories: q,
          issues: apiQuery("issues", q),
          pulls: apiQuery("pulls", q),
          users: q,
        },
      });
      const { data } = res.data as {
        data?: {
          repositories: { repositoryCount: number } | null;
          issues: { issueCount: number } | null;
          pulls: { issueCount: number } | null;
          users: { userCount: number } | null;
        };
      };
      return {
        repositories: data?.repositories?.repositoryCount,
        issues: data?.issues?.issueCount,
        pulls: data?.pulls?.issueCount,
        users: data?.users?.userCount,
      };
    },
  });
  return counts.data;
}

export type UserDetail = { name: string | null; about: string | null };

/** Names and bios, which GitHub's user search leaves out. */
export function useUserDetails(users: readonly UserHit[]) {
  const token = useAuthStore((s) => s.token);
  const ids = users.map((user) => user.node_id);
  return useQuery({
    queryKey: ["search", "user-details", ids.join(",")] as const,
    enabled: !!token && ids.length > 0,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Map<string, UserDetail>> => {
      const res = await getGitHubClient().request("POST /graphql", {
        query: `query($ids: [ID!]!) {
          nodes(ids: $ids) {
            ... on User { id name about: bio }
            ... on Organization { id name about: description }
          }
        }`,
        variables: { ids },
      });
      const { data } = res.data as {
        data?: { nodes: ({ id?: string } & UserDetail)[] };
      };
      return new Map((data?.nodes ?? []).flatMap((node) => (node?.id ? [[node.id, node]] : [])));
    },
  }).data;
}
