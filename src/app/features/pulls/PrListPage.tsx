import { Link, useNavigate } from "@tanstack/react-router";
import { GitPullRequest, GitPullRequestCreate, Search, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LiveUpdates } from "@/app/components/LiveUpdates";
import { EmptyState, ErrorState } from "@/app/components/PageState";
import { Button } from "@/app/components/ui/button";
import { Container } from "@/app/components/ui/Container";
import { type ActiveFilter, FilterBar, FilterTrigger } from "@/app/components/ui/filter-bar";
import { Input } from "@/app/components/ui/input";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import { usePullActivityFilter } from "@/app/features/activity/pages";
import { PrRow } from "@/app/features/pulls/components/PrRow";
import { PrStateTab } from "@/app/features/pulls/components/PrStateTab";
import { RecentPushBanner } from "@/app/features/pulls/components/RecentPushBanner";
import { buildPrFilterFields } from "@/app/features/pulls/filterFields";
import {
  type PrListItem,
  PULLS_SEARCH_LIMIT,
  type PullsCounts,
  usePulls,
  usePullsCounts,
} from "@/app/features/pulls/hooks";
import { buildPrTree } from "@/app/features/pulls/lib/buildPrTree";
import { usePrRowMeta } from "@/app/features/pulls/listMeta";
import { useRepoCollaborators, useRepoLabels } from "@/app/features/pulls/pickers";
import {
  activeToFilters,
  filtersToActive,
  isQuickView,
  type PullsFilters,
  type PullsSort,
  type PullsState,
  type QuickView,
  quickViewFilters,
  searchToFilters,
} from "@/app/features/pulls/search";
import { toBulkItem } from "@/app/features/repo/bulkSelection";
import { BulkSelectionProvider } from "@/app/features/repo/components/BulkSelection";
import { GroupedList } from "@/app/features/repo/components/GroupedList";
import { ListDisplayMenu } from "@/app/features/repo/components/ListDisplayMenu";
import { groupListItems } from "@/app/features/repo/listGrouping";
import { useDebouncedValue } from "@/app/hooks/useDebouncedValue";
import { useListNavigation } from "@/app/hooks/useListNavigation";
import { useMe } from "@/app/hooks/useMe";
import { useRepo } from "@/app/hooks/useRepo";
import { groupedHold, useStableList } from "@/app/hooks/useStableList";
import { cn } from "@/app/lib/cn";
import { useListGrouping } from "@/app/stores/listGrouping";

const SORT_OPTIONS: { value: PullsSort; label: string }[] = [
  { value: "newest", label: "Newest" },
  { value: "oldest", label: "Oldest" },
  { value: "updated", label: "Recently updated" },
  { value: "comments", label: "Most commented" },
];

const STATES: PullsState[] = ["open", "merged", "closed", "all"];

const QUICK_VIEWS: { view: QuickView; label: string }[] = [
  { view: "requested", label: "Needs my review" },
  { view: "mine", label: "Mine" },
  { view: "draft", label: "Drafts" },
];

/** A search that names its own state decides which rows belong here. */
const STATE_QUALIFIER = /(^|\s)-?(is|state):/i;
/** The search API allows 30 requests a minute, so wait for a pause in typing. */
const SEARCH_DELAY = 350;

const matchesState = (pr: PrListItem, state: PullsState) => {
  if (state === "all") return true;
  if (state === "open") return pr.state === "open";
  const merged = !!pr.pull_request?.merged_at;
  return pr.state === "closed" && (state === "merged" ? merged : !merged);
};

const countFor = (counts: PullsCounts | undefined, state: PullsState) => {
  if (!counts) return undefined;
  if (state !== "all") return counts[state];
  return counts.merged === undefined ? undefined : counts.open + counts.closed + counts.merged;
};

export type PrListPageProps = {
  owner: string;
  repo: string;
  /** The URL's search params: every filter lives there. */
  search: PullsFilters;
};

export function PrListPage({ owner, repo, search }: PrListPageProps) {
  const navigate = useNavigate();
  const { data: me } = useMe();
  // Typed text is a server search now, so it can't also filter activity rows.
  usePullActivityFilter("");
  const grouping = useListGrouping(owner, repo, "pulls");

  const filters = useMemo(() => searchToFilters(search), [search]);
  const state = filters.state ?? "open";
  const sort = filters.sort ?? "newest";

  const setFilters = useCallback(
    (patch: Partial<PullsFilters>, replace = false) =>
      navigate({
        from: "/$owner/$repo/pulls/",
        to: "/$owner/$repo/pulls",
        params: { owner, repo },
        search: (prev) => ({ ...prev, ...patch }),
        replace,
      }),
    [navigate, owner, repo],
  );

  const [searchText, setSearchText] = useSearchText(filters.q ?? "", setFilters);

  const pulls = usePulls(owner, repo, filters);
  const counts = usePullsCounts(owner, repo, filters);
  const total = countFor(counts.data, state);
  const defaultBranch = useRepo(owner, repo).data?.default_branch;

  const pages = pulls.data?.pages;
  const items = useMemo(() => {
    const loaded = pages?.flat() ?? [];
    // Rows closed or reopened from this page leave it before search catches up.
    // While the next filter loads, the rows on screen still belong to the last.
    return pulls.isPlaceholderData || STATE_QUALIFIER.test(filters.q ?? "")
      ? loaded
      : loaded.filter((pr) => matchesState(pr, state));
  }, [pages, pulls.isPlaceholderData, filters.q, state]);

  const numbersByPage = useMemo(
    () => pages?.map((page) => page.map((pr) => pr.number)) ?? [],
    [pages],
  );
  const rowMeta = usePrRowMeta(owner, repo, numbersByPage);

  const incomingGroups = useMemo(
    () => groupListItems(items, grouping.groupBy),
    [items, grouping.groupBy],
  );
  // Grouped hold: a row moved between groups while pointing never renders twice.
  const holdStrategy = useMemo(
    () => groupedHold<PrListItem, (typeof incomingGroups)[number]>((pr) => pr.id),
    [],
  );
  const { items: groups, listProps } = useStableList(incomingGroups, {
    key: (group) => group.key,
    resetKey: JSON.stringify([owner, repo, search, grouping.groupBy, pulls.isPlaceholderData]),
    strategy: holdStrategy,
  });
  const bulkItems = useMemo(() => items.map(toBulkItem), [items]);
  const visibleNumbers = useMemo(
    () =>
      groups
        .filter((group) => grouping.groupBy === "none" || !grouping.collapsedGroups.has(group.key))
        .flatMap((group) => group.items.map((pr) => pr.number)),
    [groups, grouping.groupBy, grouping.collapsedGroups],
  );

  const labels = useRepoLabels(owner, repo).data;
  const collaborators = useRepoCollaborators(owner, repo).data;
  const fields = useMemo(
    () =>
      buildPrFilterFields({
        owner,
        repo,
        labels: labels ?? [],
        collaborators: collaborators ?? [],
      }),
    [owner, repo, labels, collaborators],
  );
  const active = filtersToActive(filters);
  const onActiveChange = useCallback(
    (next: ActiveFilter[]) => setFilters(activeToFilters(next)),
    [setFilters],
  );
  const isFiltered = active.length > 0 || !!filters.q;
  const clearFilters = () => {
    setSearchText("");
    setFilters({ ...activeToFilters([]), q: undefined });
  };

  useListNavigation(!pulls.isPending && !pulls.isError);

  return (
    <Container className="py-6">
      <h1 className="sr-only">Pull requests</h1>
      <RecentPushBanner owner={owner} repo={repo} defaultBranch={defaultBranch} />
      <div className="mb-2 flex flex-col gap-2">
        {/* Toolbar: raised surface */}
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-lg bg-muted p-2">
          <div className="-mx-1 flex max-w-full items-center overflow-x-auto px-1">
            {STATES.map((option) => (
              <PrStateTab
                key={option}
                state={option}
                count={countFor(counts.data, option)}
                isActive={state === option}
                onClick={() => setFilters({ state: option === "open" ? undefined : option })}
              />
            ))}
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-2 @max-sm/pane:w-full">
            <div className="relative min-w-0 @max-sm/pane:flex-1">
              <Search
                aria-hidden
                className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                aria-label="Search pull requests"
                name="pull-request-search"
                autoComplete="off"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && searchText) {
                    e.stopPropagation();
                    setSearchText("");
                  }
                }}
                placeholder="Title, number or is:draft"
                className="h-7 w-56 pr-7 pl-8 text-ui @max-sm/pane:w-full"
              />
              {searchText && (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Clear search"
                  className="absolute top-0.5 right-0.5"
                  onClick={() => setSearchText("")}
                >
                  <X />
                </Button>
              )}
            </div>
            <FilterTrigger fields={fields} active={active} onChange={onActiveChange} />
            <ListDisplayMenu
              groupBy={grouping.groupBy}
              onGroupByChange={grouping.setGroupBy}
              groupKeys={groups.map((group) => group.key)}
              collapsedGroups={grouping.collapsedGroups}
              onGroupsCollapsed={grouping.setGroupsCollapsed}
              ordering={{
                value: sort,
                options: SORT_OPTIONS,
                onChange: (next) => setFilters({ sort: next === "newest" ? undefined : next }),
              }}
            />
            <Button asChild size="sm">
              <Link to="/$owner/$repo/compare/$" params={{ owner, repo, _splat: "" }}>
                <GitPullRequestCreate data-icon="inline-start" />
                New<span className="@max-sm/pane:sr-only"> pull request</span>
              </Link>
            </Button>
          </div>
        </div>

        {me && (
          <div className="flex flex-wrap items-center gap-1 px-2">
            {QUICK_VIEWS.map(({ view, label }) => {
              const on = isQuickView(filters, view, me.login);
              return (
                <Button
                  key={view}
                  size="xs"
                  variant="ghost"
                  aria-pressed={on}
                  className={cn(on ? "bg-accent text-foreground" : "text-muted-foreground")}
                  onClick={() =>
                    setFilters({
                      ...activeToFilters([]),
                      ...(on ? {} : quickViewFilters(view, me.login)),
                    })
                  }
                >
                  {label}
                </Button>
              );
            })}
          </div>
        )}

        <FilterBar fields={fields} active={active} onChange={onActiveChange} className="px-2" />
      </div>

      <BulkSelectionProvider
        owner={owner}
        repo={repo}
        kind="pulls"
        items={bulkItems}
        visible={visibleNumbers}
      >
        <LiveUpdates ready={!pulls.isPending} announce={false}>
          <div
            {...listProps}
            aria-busy={pulls.isPlaceholderData}
            className={cn(
              "mt-4 flex flex-col gap-1 transition-opacity",
              pulls.isPlaceholderData && "opacity-60",
            )}
          >
            {pulls.isPending ? (
              <PrListSkeleton />
            ) : pulls.isError && !pages ? (
              <ErrorState
                title="Couldn't load pull requests"
                error={pulls.error}
                onRetry={() => pulls.refetch()}
                action={
                  isFiltered && (
                    <Button size="sm" variant="ghost" onClick={clearFilters}>
                      Clear filters
                    </Button>
                  )
                }
              />
            ) : groups.length === 0 ? (
              isFiltered ? (
                <EmptyState
                  icon={Search}
                  title="No matching pull requests"
                  description="Nothing here matches this search and these filters."
                  action={
                    <Button size="sm" variant="secondary" onClick={clearFilters}>
                      Clear filters
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  icon={GitPullRequest}
                  title={state === "all" ? "No pull requests yet" : `No ${state} pull requests`}
                  description="Pull requests propose changes from one branch to another."
                />
              )
            ) : (
              <>
                <GroupedList
                  groups={groups}
                  groupBy={grouping.groupBy}
                  kind="pulls"
                  collapsedGroups={grouping.collapsedGroups}
                  onGroupsCollapsed={grouping.setGroupsCollapsed}
                  renderHeaderMeta={() =>
                    pulls.hasNextPage && (
                      <span className="text-caption font-normal text-muted-foreground tabular-nums">
                        {groups.length === 1 && total ? `of ${total.toLocaleString()}` : "loaded"}
                      </span>
                    )
                  }
                  renderItems={(groupItems) =>
                    buildPrTree(groupItems, rowMeta, defaultBranch).map((node) => (
                      <PrRow
                        key={node.pr.id}
                        owner={owner}
                        repo={repo}
                        pr={node.pr}
                        meta={rowMeta.get(node.pr.number)}
                        depth={node.depth}
                        treePosition={node.treePosition}
                        ancestorContinuations={node.ancestorContinuations}
                      />
                    ))
                  }
                />
                <ListFooter
                  shown={items.length}
                  total={total}
                  hasMore={pulls.hasNextPage}
                  isFetching={pulls.isFetchingNextPage}
                  failed={pulls.isFetchNextPageError}
                  onMore={() => pulls.fetchNextPage()}
                />
              </>
            )}
          </div>
        </LiveUpdates>
      </BulkSelectionProvider>
    </Container>
  );
}

/** The search box: typing reaches the URL after a pause, and the URL can change it back. */
function useSearchText(
  urlText: string,
  setFilters: (patch: Partial<PullsFilters>, replace?: boolean) => void,
) {
  const [text, setText] = useState(urlText);
  const debounced = useDebouncedValue(text, SEARCH_DELAY);
  const sent = useRef(urlText);

  // Back, forward or a link changed the search.
  useEffect(() => {
    if (urlText === sent.current) return;
    sent.current = urlText;
    setText(urlText);
  }, [urlText]);

  useEffect(() => {
    // `text` is newer than `debounced` until typing stops.
    if (debounced !== text || debounced.trim() === sent.current) return;
    sent.current = debounced.trim();
    setFilters({ q: sent.current || undefined }, true);
  }, [debounced, text, setFilters]);

  return [text, setText] as const;
}

function ListFooter({
  shown,
  total,
  hasMore,
  isFetching,
  failed,
  onMore,
}: {
  shown: number;
  total: number | undefined;
  hasMore: boolean;
  isFetching: boolean;
  failed: boolean;
  onMore: () => void;
}) {
  const capped = !hasMore && total !== undefined && total > PULLS_SEARCH_LIMIT;
  if (!hasMore && !capped) return null;
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 py-3 text-caption text-muted-foreground">
      <span className="tabular-nums">
        {total === undefined
          ? `Showing ${shown.toLocaleString()}`
          : `Showing ${shown.toLocaleString()} of ${total.toLocaleString()}`}
      </span>
      {hasMore ? (
        <Button size="sm" variant="secondary" disabled={isFetching} onClick={onMore}>
          {isFetching ? "Loading…" : failed ? "Couldn't load more. Try again" : "Load more"}
        </Button>
      ) : (
        <span>GitHub search stops at 1,000 results. Add a filter to see the rest.</span>
      )}
    </div>
  );
}

function PrListSkeleton() {
  const widths = [70, 56, 80, 46, 66, 74, 60];
  return (
    <SkeletonGroup label="Loading pull requests" className="skeleton-fade">
      {widths.map((w) => (
        <div key={w} className="flex items-start gap-3 py-3 pr-4 pl-10">
          <Skeleton className="size-4 shrink-0 rounded-full" />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <Skeleton className="h-3.5" style={{ width: `${w}%` }} />
            <Skeleton className="h-3 w-2/3" />
          </div>
        </div>
      ))}
    </SkeletonGroup>
  );
}
