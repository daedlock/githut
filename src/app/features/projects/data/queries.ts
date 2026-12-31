/**
 * Query hooks for GitHub Projects (docs/design/projects.md §9, §13).
 *
 * Items stream: a cold load publishes each page of 100 as it arrives, so the
 * first rows render in well under a second. A refresh of cached data swaps in
 * once complete, so rows never flash back to a partial list.
 */
import { type QueryClient, queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import {
  fetchItemDetail,
  fetchItemsPage,
  fetchOwnerProjects,
  fetchOwners,
  fetchProjectMeta,
  fetchRepoPeople,
  fetchRepoPickers,
  fetchRepoProjects,
  fetchStatusUpdates,
  fetchViewerRepos,
  fetchViewMembers,
  fetchWorkflows,
  searchIssues,
} from "./api";
import { persisted, restore } from "./persist";
import type { Item, OwnerKind, ProjectMeta, ProjectSummary } from "./types";
import { withMoves, writesSettled } from "./writeQueue";

export const projectKeys = {
  all: ["projects"] as const,
  owners: () => ["projects", "owners"] as const,
  ownerProjects: (login: string) => ["projects", "owner", login] as const,
  repoProjects: (owner: string, repo: string) => ["projects", "repo", owner, repo] as const,
  meta: (kind: OwnerKind, login: string, number: number) =>
    ["projects", "meta", kind, login, number] as const,
  items: (projectId: string, archived = false) =>
    ["projects", "items", projectId, archived] as const,
  members: (projectId: string, query = "", archived = false) =>
    query
      ? (["projects", "members", projectId, archived, query] as const)
      : (["projects", "members", projectId] as const),
  detail: (contentId: string) => ["projects", "detail", contentId] as const,
  updates: (projectId: string) => ["projects", "updates", projectId] as const,
  workflows: (projectId: string) => ["projects", "workflows", projectId] as const,
  viewerRepos: () => ["projects", "viewer-repos"] as const,
  repoPickers: (nameWithOwner: string) => ["projects", "repo-pickers", nameWithOwner] as const,
  search: (q: string) => ["projects", "search", q] as const,
};

// ─── Directory ──────────────────────────────────────────────────────────────

export const ownersQuery = () =>
  queryOptions({ queryKey: projectKeys.owners(), queryFn: fetchOwners, staleTime: 10 * 60_000 });

export function useProjectOwners() {
  return useQuery(ownersQuery());
}

export const ownerProjectsQuery = (login: string) =>
  queryOptions({
    queryKey: projectKeys.ownerProjects(login),
    queryFn: persisted(projectKeys.ownerProjects(login), () => fetchOwnerProjects(login)),
  });

export const repoProjectsQuery = (owner: string, repo: string) =>
  queryOptions({
    queryKey: projectKeys.repoProjects(owner, repo),
    queryFn: persisted(projectKeys.repoProjects(owner, repo), () => fetchRepoProjects(owner, repo)),
  });

/** Restores a persisted snapshot into an empty cache entry before the network answers. */
export function useRestore(key: readonly unknown[], enabled = true) {
  const qc = useQueryClient();
  const hash = JSON.stringify(key);
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed by hash.
  useEffect(() => {
    if (enabled) void restore(qc, key);
  }, [qc, hash, enabled]);
}

// ─── Project ────────────────────────────────────────────────────────────────

export const metaQuery = (kind: OwnerKind, login: string, number: number) =>
  queryOptions({
    queryKey: projectKeys.meta(kind, login, number),
    queryFn: persisted(projectKeys.meta(kind, login, number), () =>
      fetchProjectMeta(kind, login, number),
    ),
    retry: (count, error) =>
      !(error instanceof Error && /unavailable/i.test(error.message)) && count < 1,
  });

export function useProjectMeta(kind: OwnerKind, login: string, number: number) {
  useRestore(projectKeys.meta(kind, login, number));
  return useQuery(metaQuery(kind, login, number));
}

/** Seed the meta from a directory row, so the header renders at once (§9). */
export function seedMetaFromSummary(qc: QueryClient, p: ProjectSummary) {
  const key = projectKeys.meta(
    p.owner.__typename === "Organization" ? "orgs" : "users",
    p.owner.login,
    p.number,
  );
  if (qc.getQueryData(key)) return;
  // Not set as data (fields/views are unknown) — only used as placeholder by the header.
  qc.setQueryData(["projects", "summary", key], p);
}

export interface ItemsData {
  items: Item[];
  totalCount: number;
  complete: boolean;
}

export const itemsQuery = (qc: QueryClient, projectId: string, archived = false) => {
  const key = projectKeys.items(projectId, archived);
  return queryOptions({
    queryKey: key,
    queryFn: persisted(key, async ({ signal }: { signal?: AbortSignal }) => {
      // Publish partial pages only while nothing complete is showing (a cold
      // load). A restored snapshot or a refresh keeps the complete list.
      let published: ItemsData | undefined;
      const showingComplete = () => {
        const current = qc.getQueryData<ItemsData>(key);
        return !!current?.complete && current !== published;
      };
      const items: Item[] = [];
      let after: string | null = null;
      let totalCount = 0;
      const checkAborted = () => {
        if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      };
      // A page read before an edit is saved would show the old value again.
      await writesSettled(qc, projectId);
      for (;;) {
        checkAborted();
        const page = await fetchItemsPage(projectId, after, archived);
        // An edit made while we loaded cancels this refresh: publish and store nothing more.
        checkAborted();
        items.push(...page.items);
        totalCount = page.totalCount;
        if (!page.hasNextPage || !page.endCursor) break;
        after = page.endCursor;
        // Cold load: publish progress. Refresh: keep showing the complete cached list.
        if (!showingComplete()) {
          published = { items: [...items], totalCount, complete: false };
          qc.setQueryData<ItemsData>(key, published);
        }
      }
      const shown = qc.getQueryData<ItemsData>(key)?.items ?? [];
      const current = withMoves(qc, projectId, archived, items, shown);
      totalCount += current.length - items.length;
      return { items: current, totalCount, complete: true } satisfies ItemsData;
    }),
  });
};

export function useProjectItems(projectId: string | undefined, archived = false) {
  const qc = useQueryClient();
  useRestore(projectKeys.items(projectId ?? "", archived), !!projectId);
  return useQuery({
    ...itemsQuery(qc, projectId ?? "", archived),
    enabled: !!projectId,
  });
}

/** Ids GitHub matches for a view's saved filter (exact membership). */
export function useViewMembers(
  projectId: string | undefined,
  filter: string | null,
  enabled = true,
  archived = false,
) {
  return useQuery({
    queryKey: projectKeys.members(projectId ?? "", filter ?? "", archived),
    queryFn: () => fetchViewMembers(projectId!, filter!, archived),
    enabled: enabled && !!projectId && !!filter,
    staleTime: 30_000,
  });
}

export const detailQuery = (contentId: string) =>
  queryOptions({
    queryKey: projectKeys.detail(contentId),
    queryFn: () => fetchItemDetail(contentId),
  });

export function useItemDetail(contentId: string | null | undefined) {
  return useQuery({ ...detailQuery(contentId ?? ""), enabled: !!contentId });
}

export function useStatusUpdates(projectId: string | undefined) {
  return useQuery({
    queryKey: projectKeys.updates(projectId ?? ""),
    queryFn: () => fetchStatusUpdates(projectId!),
    enabled: !!projectId,
  });
}

export function useWorkflows(projectId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: projectKeys.workflows(projectId ?? ""),
    queryFn: () => fetchWorkflows(projectId!),
    enabled: enabled && !!projectId,
  });
}

export function useViewerRepos(enabled = true) {
  return useQuery({
    queryKey: projectKeys.viewerRepos(),
    queryFn: fetchViewerRepos,
    enabled,
    staleTime: 10 * 60_000,
  });
}

export function useRepoPickers(nameWithOwner: string | null | undefined) {
  return useQuery({
    queryKey: projectKeys.repoPickers(nameWithOwner ?? ""),
    queryFn: () => fetchRepoPickers(nameWithOwner!),
    enabled: !!nameWithOwner,
    staleTime: 5 * 60_000,
  });
}

/** People beyond the first page of a big repository, by name. */
export function useRepoPeopleSearch(nameWithOwner: string | null | undefined, query: string) {
  return useQuery({
    queryKey: [...projectKeys.repoPickers(nameWithOwner ?? ""), "people", query],
    queryFn: () => fetchRepoPeople(nameWithOwner!, query),
    enabled: !!nameWithOwner && query.length > 0,
    staleTime: 60_000,
    placeholderData: (prev) => prev,
  });
}

export function useIssueSearch(q: string, enabled: boolean) {
  return useQuery({
    queryKey: projectKeys.search(q),
    queryFn: () => searchIssues(q),
    enabled: enabled && q.trim().length > 0,
    staleTime: 60_000,
    placeholderData: (prev) => prev,
  });
}

export type { ProjectMeta };
