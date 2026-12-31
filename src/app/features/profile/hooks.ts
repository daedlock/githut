import { queryOptions, useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { useMe } from "@/app/hooks/useMe";
import { getGitHubClient } from "@/app/lib/github/client";
import { errorStatus } from "@/app/lib/github/errors";
import { hasNextPage } from "@/app/lib/github/paginate";
import { retrySessionExpiry } from "@/app/lib/query";
import { useAuthStore } from "@/app/stores/auth";
import type { RepoSummary } from "@/shared/types";
import {
  type GitHubEvent,
  GitHubEventSchema,
  type GitHubProfile,
  GitHubProfileSchema,
  type OrgMember,
  OrgMemberSchema,
  type ProfileExtras,
  ProfileExtrasSchema,
  ProfileRepoSchema,
  type UserOrg,
  UserOrgSchema,
} from "./schemas";

// ─── Query keys ────────────────────────────────────────────────────────────

export const profileKeys = {
  user: (login: string) => ["profile", login] as const,
  repos: (login: string, own: boolean) => ["profile-repos", login, own] as const,
  extras: (login: string) => ["profile-extras", login] as const,
  orgs: (login: string) => ["profile-orgs", login] as const,
  members: (org: string) => ["profile-members", org] as const,
  readme: (login: string, isOrg: boolean) => ["profile-readme", login, isOrg] as const,
  events: (login: string, isOrg: boolean) => ["profile-events", login, isOrg] as const,
};

// ─── Helpers ───────────────────────────────────────────────────────────────

function decodeBase64Utf8(b64: string): string {
  const clean = b64.replace(/\s/g, "");
  const binary = atob(clean);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder("utf-8").decode(bytes);
}

/**
 * Pages of a listing, up to a limit: an organization can have thousands of
 * repositories, and 60 requests to draw one page would spend the hour's rate.
 */
const MAX_PAGES = 5;
export type Listed<T> = { items: T[]; more: boolean };

async function fetchSomePages<T>(
  fetchPage: (page: number) => Promise<{ data: unknown; headers: { link?: string } }>,
  parse: (data: unknown) => T[],
  maxPages = MAX_PAGES,
): Promise<Listed<T>> {
  const items: T[] = [];
  for (let page = 1; ; page++) {
    const res = await fetchPage(page);
    items.push(...parse(res.data));
    if (!hasNextPage(res.headers.link)) return { items, more: false };
    if (page === maxPages) return { items, more: true };
  }
}

// ─── Transforms ────────────────────────────────────────────────────────────

export type ProfileRepo = RepoSummary & { fork: boolean; archived: boolean };

function toProfileRepo(r: z.infer<typeof ProfileRepoSchema>): ProfileRepo {
  return {
    fork: r.fork,
    archived: !!r.archived,
    id: r.id,
    name: r.name,
    fullName: r.full_name,
    owner: { login: r.owner.login, avatarUrl: r.owner.avatar_url, type: r.owner.type },
    description: r.description,
    language: r.language,
    stars: r.stargazers_count,
    pushedAt: r.pushed_at ?? new Date(0).toISOString(),
    visibility: r.private ? "private" : "public",
  };
}

// ─── Query options ─────────────────────────────────────────────────────────

export const profileQueryOptions = (login: string) =>
  queryOptions({
    queryKey: profileKeys.user(login),
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<GitHubProfile> => {
      const client = getGitHubClient();
      const res = await client.request("GET /users/{username}", { username: login });
      return GitHubProfileSchema.parse(res.data);
    },
  });

export const profileReposQueryOptions = (login: string, isOrg: boolean, own: boolean) =>
  queryOptions({
    queryKey: profileKeys.repos(login, own),
    staleTime: 5 * 60_000,
    queryFn: ({ signal }): Promise<Listed<ProfileRepo>> => {
      const client = getGitHubClient();
      const common = {
        sort: "pushed",
        direction: "desc",
        per_page: 100,
        request: { signal },
      } as const;
      return fetchSomePages(
        (page) =>
          isOrg
            ? client.request("GET /orgs/{org}/repos", { ...common, org: login, type: "all", page })
            : own
              ? // Your own private repositories are only in this listing.
                client.request("GET /user/repos", { ...common, affiliation: "owner", page })
              : client.request("GET /users/{username}/repos", {
                  ...common,
                  username: login,
                  type: "owner",
                  page,
                }),
        (data) => z.array(ProfileRepoSchema).parse(data).map(toProfileRepo),
      );
    },
  });

const EXTRAS_QUERY = `query ProfileExtras($login: String!) {
  repositoryOwner(login: $login) {
    ... on User { viewerIsFollowing isViewer pinnedItems(first: 6, types: REPOSITORY) { ...Pins } }
    ... on Organization {
      viewerIsFollowing
      membersWithRole { totalCount }
      teams(first: 100, orderBy: { field: NAME, direction: ASC }) {
        totalCount
        nodes { id name description url members { totalCount } }
      }
      pinnedItems(first: 6, types: REPOSITORY) { ...Pins }
    }
  }
}
fragment Pins on PinnableItemConnection {
  nodes {
    ... on Repository {
      databaseId name nameWithOwner description isPrivate stargazerCount pushedAt
      primaryLanguage { name }
      owner { __typename login avatarUrl }
    }
  }
}`;

/** Pins, follow state, teams and the member count, which REST doesn't have or won't say. */
export const profileExtrasQueryOptions = (login: string) =>
  queryOptions({
    queryKey: profileKeys.extras(login),
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<ProfileExtras & { pinned: RepoSummary[] }> => {
      // `request` keeps what did resolve when one field is refused.
      const res = await getGitHubClient().request("POST /graphql", {
        query: EXTRAS_QUERY,
        variables: { login },
      });
      const { data, errors } = res.data as {
        data?: { repositoryOwner?: unknown };
        errors?: { message: string }[];
      };
      if (!data?.repositoryOwner)
        throw new Error(errors?.[0]?.message ?? "GitHub sent no profile details");
      const extras = ProfileExtrasSchema.parse(data.repositoryOwner);
      const pinned = (extras.pinnedItems?.nodes ?? []).flatMap((repo) =>
        repo
          ? {
              id: repo.databaseId,
              name: repo.name,
              fullName: repo.nameWithOwner,
              owner: {
                login: repo.owner.login,
                avatarUrl: repo.owner.avatarUrl,
                type:
                  repo.owner.__typename === "Organization"
                    ? ("Organization" as const)
                    : ("User" as const),
              },
              description: repo.description,
              language: repo.primaryLanguage?.name ?? null,
              stars: repo.stargazerCount,
              pushedAt: repo.pushedAt ?? new Date(0).toISOString(),
              visibility: repo.isPrivate ? ("private" as const) : ("public" as const),
            }
          : [],
      );
      return { ...extras, pinned };
    },
  });

export const userOrgsQueryOptions = (login: string) =>
  queryOptions({
    queryKey: profileKeys.orgs(login),
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<UserOrg[]> => {
      const client = getGitHubClient();
      const res = await client.request("GET /users/{username}/orgs", {
        username: login,
        per_page: 100,
      });
      return z.array(UserOrgSchema).parse(res.data);
    },
  });

export const profileReadmeQueryOptions = (login: string, isOrg: boolean) =>
  queryOptions({
    queryKey: profileKeys.readme(login, isOrg),
    staleTime: 5 * 60 * 1000,
    retry: retrySessionExpiry,
    queryFn: async (): Promise<string | null> => {
      const client = getGitHubClient();
      try {
        if (isOrg) {
          const res = await client.request("GET /repos/{owner}/{repo}/contents/{path}", {
            owner: login,
            repo: ".github",
            path: "profile/README.md",
          });
          const data = res.data as { content?: string; encoding?: string };
          if (data.encoding === "base64" && data.content) return decodeBase64Utf8(data.content);
          return null;
        }
        const res = await client.request("GET /repos/{owner}/{repo}/readme", {
          owner: login,
          repo: login,
        });
        if (res.data.encoding === "base64" && res.data.content) {
          return decodeBase64Utf8(res.data.content);
        }
        return null;
      } catch (error) {
        if (errorStatus(error) === 404) return null;
        throw error;
      }
    },
  });

/** GitHub keeps the last 30 days of public events, 300 at most. */
export const MAX_EVENTS = 300;

export const userEventsQueryOptions = (login: string, isOrg: boolean) =>
  queryOptions({
    queryKey: profileKeys.events(login, isOrg),
    staleTime: 5 * 60 * 1000,
    retry: retrySessionExpiry,
    queryFn: async ({ signal }): Promise<GitHubEvent[]> => {
      const client = getGitHubClient();
      const { items } = await fetchSomePages(
        (page) =>
          isOrg
            ? client.request("GET /orgs/{org}/events", {
                org: login,
                per_page: 100,
                page,
                request: { signal },
              })
            : client.request("GET /users/{username}/events/public", {
                username: login,
                per_page: 100,
                page,
                request: { signal },
              }),
        (data) => z.array(GitHubEventSchema).parse(data),
        MAX_EVENTS / 100,
      );
      return items;
    },
  });

export const orgMembersQueryOptions = (org: string) =>
  queryOptions({
    queryKey: profileKeys.members(org),
    staleTime: 5 * 60 * 1000,
    retry: retrySessionExpiry,
    queryFn: ({ signal }): Promise<Listed<OrgMember>> => {
      const client = getGitHubClient();
      return fetchSomePages(
        (page) =>
          client.request("GET /orgs/{org}/members", {
            org,
            per_page: 100,
            page,
            request: { signal },
          }),
        (data) => z.array(OrgMemberSchema).parse(data),
      );
    },
  });

// ─── Hooks ─────────────────────────────────────────────────────────────────

/** Fetch a user or organization profile. Works for both via GET /users/{login}. */
export function useProfile(login: string) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    ...profileQueryOptions(login),
    enabled: !!token && !!login,
  });
}

/** Whether this is the signed-in account's page. Undefined until we know who that is. */
export function useIsOwnProfile(login: string): boolean | undefined {
  const { data, isError } = useMe();
  if (data) return data.login.toLowerCase() === login.toLowerCase();
  return isError ? false : undefined;
}

/** Fetch repositories for a user or org profile page. */
export function useProfileRepos(login: string, isOrg: boolean | undefined) {
  const token = useAuthStore((s) => s.token);
  const own = useIsOwnProfile(login);
  return useQuery({
    ...profileReposQueryOptions(login, !!isOrg, !!own),
    enabled: !!token && !!login && isOrg !== undefined && own !== undefined,
  });
}

export function useProfileExtras(login: string) {
  const token = useAuthStore((s) => s.token);
  return useQuery({ ...profileExtrasQueryOptions(login), enabled: !!token && !!login });
}

/** Fetch organizations a user belongs to. */
export function useUserOrgs(login: string) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    ...userOrgsQueryOptions(login),
    enabled: !!token && !!login,
  });
}

/**
 * Fetch the profile README markdown for a user or org.
 *
 *   User: `{login}/{login}` repo → README at root
 *   Org:  `{login}/.github`   repo → `profile/README.md`
 *
 * Returns `null` (not an error) when the special repo doesn't exist — that's
 * the common case and shouldn't poison the query state.
 */
export function useProfileReadme(login: string, isOrg: boolean | undefined) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    ...profileReadmeQueryOptions(login, !!isOrg),
    enabled: !!token && !!login && isOrg !== undefined,
  });
}

/** Recent public events, newest first. */
export function useUserEvents(login: string, isOrg: boolean | undefined) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    ...userEventsQueryOptions(login, !!isOrg),
    enabled: !!token && !!login && isOrg !== undefined,
  });
}

/** Fetch members of an organization. Requires authenticated org membership. */
export function useOrgMembers(org: string) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    ...orgMembersQueryOptions(org),
    enabled: !!token && !!org,
  });
}
