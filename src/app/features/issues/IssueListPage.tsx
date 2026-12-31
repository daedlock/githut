import { Link, useNavigate } from "@tanstack/react-router";
import { CheckCircle2, CircleDot, Pin, Plus, Search, X } from "lucide-react";
import { useCallback, useMemo, useRef } from "react";
import { LiveUpdates } from "@/app/components/LiveUpdates";
import { EmptyState, ErrorState } from "@/app/components/PageState";
import { Button } from "@/app/components/ui/button";
import { Container } from "@/app/components/ui/Container";
import { type ActiveFilter, FilterBar, FilterTrigger } from "@/app/components/ui/filter-bar";
import { Input } from "@/app/components/ui/input";
import { useIssueActivityFilter } from "@/app/features/activity/pages";
import { IssueListSkeleton } from "@/app/features/issues/components/IssueListSkeleton";
import { IssueRow } from "@/app/features/issues/components/IssueRow";
import { IssueStateIcon } from "@/app/features/issues/components/IssueStateIcon";
import { StateTab } from "@/app/features/issues/components/StateTab";
import { ME, NONE } from "@/app/features/issues/filters";
import { SEARCH_LIMIT, useIssueList } from "@/app/features/issues/list";
import {
  type PinnedIssue,
  useAssignableUsers,
  useIssueTypes,
  useMilestones,
  usePinnedIssues,
} from "@/app/features/issues/repoData";
import type { RepoIssue } from "@/app/features/issues/schemas";
import {
  activeToSearch,
  activityFilters,
  type IssueSearch,
  type IssueSort,
  resolveListFilters,
} from "@/app/features/issues/search";
import { useSearchText } from "@/app/features/issues/useSearchText";
import { useRepoLabels } from "@/app/features/pulls/pickers";
import { toBulkItem } from "@/app/features/repo/bulkSelection";
import { BulkSelectionProvider } from "@/app/features/repo/components/BulkSelection";
import { GroupedList } from "@/app/features/repo/components/GroupedList";
import { GROUPING_OPTIONS, ListDisplayMenu } from "@/app/features/repo/components/ListDisplayMenu";
import { buildRepoFilterFields } from "@/app/features/repo/filterFields";
import { groupListItems } from "@/app/features/repo/listGrouping";
import { useKeybindings } from "@/app/hooks/useKeybindings";
import { useListNavigation } from "@/app/hooks/useListNavigation";
import { groupedHold, useStableList } from "@/app/hooks/useStableList";
import { cn } from "@/app/lib/cn";
import { useListGrouping } from "@/app/stores/listGrouping";

const SORT_OPTIONS: { value: IssueSort; label: string }[] = [
  { value: "newest", label: "Newest" },
  { value: "oldest", label: "Oldest" },
  { value: "updated", label: "Recently updated" },
  { value: "comments", label: "Most commented" },
  { value: "reactions", label: "Most reactions" },
];

// The list shows one state at a time, so grouping by it would make one group.
const ISSUE_GROUPINGS = GROUPING_OPTIONS.filter((option) => option.value !== "status");

const QUICK_VIEWS: { label: string; filter: ActiveFilter }[] = [
  { label: "Assigned to me", filter: { fieldId: "assignee", op: "is", value: ME } },
  { label: "Created by me", filter: { fieldId: "author", op: "is", value: ME } },
  { label: "Unassigned", filter: { fieldId: "assignee", op: "is", value: NONE } },
];

export function IssueListPage({
  owner,
  repo,
  search,
}: {
  owner: string;
  repo: string;
  /** The URL's search params: everything that decides what shows lives there. */
  search: IssueSearch;
}) {
  const navigate = useNavigate();
  const list = useMemo(() => resolveListFilters(search), [search]);
  const query = useIssueList(owner, repo, list);
  const { issues, counts, total } = query;
  const activity = useMemo(() => activityFilters(list), [list]);
  useIssueActivityFilter(activity.state, activity.text, activity.filters);

  const setSearch = useCallback(
    (patch: Partial<IssueSearch>, replace = false) =>
      void navigate({
        to: "/$owner/$repo/issues",
        params: { owner, repo },
        search: (prev) => ({ ...(prev as IssueSearch), ...patch }),
        replace,
      }),
    [navigate, owner, repo],
  );
  const [text, setText] = useSearchText(search.q ?? "", (q) =>
    setSearch({ q: q || undefined }, true),
  );
  const setActive = useCallback(
    (active: ActiveFilter[]) => setSearch(activeToSearch(active)),
    [setSearch],
  );
  const filtered = list.active.length > 0 || !!search.q;
  const clearFilters = () => {
    setText("");
    setSearch({ ...activeToSearch([]), q: undefined });
  };

  const searchRef = useRef<HTMLInputElement>(null);
  useKeybindings(
    useMemo(
      () => ({
        c: () => void navigate({ to: "/$owner/$repo/issues/new", params: { owner, repo } }),
        "/": () => {
          searchRef.current?.focus();
          searchRef.current?.select();
        },
      }),
      [navigate, owner, repo],
    ),
  );
  useListNavigation(!query.isPending && !query.isError);

  const grouping = useListGrouping(owner, repo, "issues");
  // The list shows open or closed issues, never both: one status heading over
  // everything would say nothing.
  const groupBy = grouping.groupBy === "status" ? "none" : grouping.groupBy;
  const incomingGroups = useMemo(() => groupListItems(issues, groupBy), [issues, groupBy]);
  // Grouped hold: a row moved between groups while pointing never renders twice.
  const holdStrategy = useMemo(
    () => groupedHold<RepoIssue, (typeof incomingGroups)[number]>((issue) => issue.id),
    [],
  );
  const { items: groups, listProps } = useStableList(incomingGroups, {
    key: (group) => group.key,
    resetKey: JSON.stringify([owner, repo, search, groupBy, query.isPlaceholderData]),
    strategy: holdStrategy,
  });
  const bulkItems = useMemo(() => issues.map(toBulkItem), [issues]);
  const visibleNumbers = useMemo(
    () =>
      groups
        .filter((group) => groupBy === "none" || !grouping.collapsedGroups.has(group.key))
        .flatMap((group) => group.items.map((issue) => issue.number)),
    [groups, groupBy, grouping.collapsedGroups],
  );

  const labels = useRepoLabels(owner, repo).data;
  const people = useAssignableUsers(owner, repo).data;
  const milestones = useMilestones(owner, repo).data;
  const types = useIssueTypes(owner, repo).data;
  const fields = useMemo(
    () =>
      buildRepoFilterFields({
        labels: labels ?? [],
        collaborators: people ?? [],
        milestones: milestones ?? [],
        types: types ?? [],
        special: true,
        include: [
          "label",
          "assignee",
          "author",
          "milestone",
          // Most repositories have no types; a link that filters by one still shows its pill.
          ...(types?.length || search.type || search.excludeType ? (["type"] as const) : []),
        ],
      }),
    [labels, people, milestones, types, search.type, search.excludeType],
  );

  return (
    <Container className="py-6">
      <h1 className="sr-only">Issues</h1>
      <div className="mb-2 flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-lg bg-muted p-2">
          <div className="flex items-center">
            {(["open", "closed"] as const).map((state) => (
              <StateTab
                key={state}
                state={state}
                count={counts[state]}
                isActive={list.state === state}
                onClick={() => {
                  // A typed `is:closed` would keep overriding the tab.
                  const q = list.typed.state ? list.typed.terms : text.trim();
                  if (list.typed.state) setText(q);
                  setSearch({ state: state === "open" ? undefined : state, q: q || undefined });
                }}
              />
            ))}
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-2 @max-xl/pane:w-full">
            <div className="relative min-w-0 @max-xl/pane:flex-1">
              <Search
                aria-hidden
                className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                ref={searchRef}
                aria-label="Search issues"
                aria-keyshortcuts="/"
                name="issue-search"
                autoComplete="off"
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== "Escape") return;
                  e.stopPropagation();
                  if (text) setText("");
                  else e.currentTarget.blur();
                }}
                placeholder="Title, text or number"
                className="h-7 w-56 pr-7 pl-8 text-ui @max-xl/pane:w-full"
              />
              {text && (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Clear search"
                  className="absolute top-0.5 right-0.5"
                  onClick={() => setText("")}
                >
                  <X />
                </Button>
              )}
            </div>
            <FilterTrigger fields={fields} active={list.active} onChange={setActive} />
            <ListDisplayMenu
              groupBy={groupBy}
              onGroupByChange={grouping.setGroupBy}
              groupingOptions={ISSUE_GROUPINGS}
              groupKeys={groups.map((group) => group.key)}
              collapsedGroups={grouping.collapsedGroups}
              onGroupsCollapsed={grouping.setGroupsCollapsed}
              ordering={{
                value: list.sort,
                options: SORT_OPTIONS,
                onChange: (sort) => setSearch({ sort: sort === "newest" ? undefined : sort }),
              }}
            />
            <Button asChild size="sm">
              <Link
                to="/$owner/$repo/issues/new"
                params={{ owner, repo }}
                aria-keyshortcuts="c"
                title="New issue (C)"
              >
                <Plus data-icon="inline-start" />
                New<span className="@max-xl/pane:sr-only"> issue</span>
              </Link>
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1 px-2">
          {QUICK_VIEWS.map(({ label, filter }) => {
            const on =
              list.active.length === 1 &&
              (["fieldId", "op", "value"] as const).every(
                (key) => list.active[0]?.[key] === filter[key],
              );
            return (
              <Button
                key={label}
                size="xs"
                variant="ghost"
                aria-pressed={on}
                className={on ? "bg-accent text-foreground" : "text-muted-foreground"}
                onClick={() => setActive(on ? [] : [filter])}
              >
                {label}
              </Button>
            );
          })}
        </div>

        <FilterBar fields={fields} active={list.active} onChange={setActive} className="px-2" />
      </div>

      {!filtered && list.state === "open" && <PinnedIssues owner={owner} repo={repo} />}

      <BulkSelectionProvider
        owner={owner}
        repo={repo}
        kind="issues"
        items={bulkItems}
        visible={visibleNumbers}
      >
        <LiveUpdates ready={!query.isPending} announce={false}>
          <div
            {...listProps}
            aria-busy={query.isPlaceholderData}
            className={cn(
              "mt-4 flex flex-col gap-1 transition-opacity",
              query.isPlaceholderData && "opacity-60",
            )}
          >
            {query.isPending ? (
              <IssueListSkeleton />
            ) : query.isError && !query.data ? (
              <ErrorState
                title="Couldn't load issues"
                error={query.error}
                onRetry={() => query.refetch()}
                action={
                  filtered && (
                    <Button size="sm" variant="ghost" onClick={clearFilters}>
                      Clear filters
                    </Button>
                  )
                }
              />
            ) : groups.length === 0 ? (
              <NoIssues
                owner={owner}
                repo={repo}
                state={list.state}
                filtered={filtered}
                elsewhere={counts[list.state === "open" ? "closed" : "open"]}
                onClear={clearFilters}
              />
            ) : (
              <>
                <GroupedList
                  groups={groups}
                  groupBy={groupBy}
                  kind="issues"
                  collapsedGroups={grouping.collapsedGroups}
                  onGroupsCollapsed={grouping.setGroupsCollapsed}
                  renderHeaderMeta={() => query.hasNextPage && "loaded"}
                  renderItems={(items) =>
                    items.map((issue) => (
                      <IssueRow key={issue.id} issue={issue} owner={owner} repo={repo} />
                    ))
                  }
                />
                <ListFooter
                  shown={issues.length}
                  total={total}
                  hasMore={query.hasNextPage}
                  isFetching={query.isFetchingNextPage}
                  failed={query.isFetchNextPageError}
                  onMore={() => void query.fetchNextPage()}
                />
              </>
            )}
          </div>
        </LiveUpdates>
      </BulkSelectionProvider>
    </Container>
  );
}

/** Up to three issues the repository keeps on top. */
function PinnedIssues({ owner, repo }: { owner: string; repo: string }) {
  const pinned = usePinnedIssues(owner, repo).data;
  if (!pinned?.length) return null;
  return (
    <section aria-label="Pinned issues" className="mt-4 flex flex-col gap-1">
      {pinned.map((issue: PinnedIssue) => (
        <Link
          key={issue.number}
          to="/$owner/$repo/issues/$number"
          params={{ owner, repo, number: issue.number }}
          className="flex items-center gap-3 rounded-lg py-2 pr-4 pl-10 text-ui outline-none transition-colors hover:bg-muted focus-visible:ring-1 focus-visible:ring-ring"
        >
          <IssueStateIcon
            state={issue.state === "OPEN" ? "open" : "closed"}
            reason={issue.stateReason}
          />
          <span className="min-w-0 truncate text-body font-[475] text-foreground">
            {issue.title}
          </span>
          <span className="shrink-0 font-mono text-muted-foreground">#{issue.number}</span>
          <Pin className="ml-auto size-3.5 shrink-0 text-muted-foreground" aria-label="Pinned" />
        </Link>
      ))}
    </section>
  );
}

function NoIssues({
  owner,
  repo,
  state,
  filtered,
  elsewhere,
  onClear,
}: {
  owner: string;
  repo: string;
  state: "open" | "closed";
  filtered: boolean;
  /** How many match under the other tab. */
  elsewhere: number | undefined;
  onClear: () => void;
}) {
  if (filtered)
    return (
      <EmptyState
        icon={Search}
        title={`No ${state} issues match`}
        description={
          elsewhere
            ? `${elsewhere.toLocaleString()} ${state === "open" ? "closed" : "open"} ${elsewhere === 1 ? "issue does" : "issues do"}.`
            : "Try fewer filters or different words."
        }
        action={
          <Button size="sm" variant="secondary" onClick={onClear}>
            Clear filters
          </Button>
        }
      />
    );
  if (state === "closed") return <EmptyState icon={CheckCircle2} title="No closed issues" />;
  return (
    <EmptyState
      icon={CircleDot}
      title="No open issues"
      description="Report a bug, ask for a change, or write down something to do."
      action={
        <Button asChild size="sm" variant="secondary">
          <Link to="/$owner/$repo/issues/new" params={{ owner, repo }}>
            New issue
          </Link>
        </Button>
      }
    />
  );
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
  if (!hasMore && !(total !== undefined && total > SEARCH_LIMIT)) return null;
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 py-3 text-caption text-muted-foreground">
      <span className="tabular-nums">
        Showing {shown.toLocaleString()}
        {total !== undefined && ` of ${total.toLocaleString()}`}
      </span>
      {hasMore ? (
        <Button size="sm" variant="secondary" disabled={isFetching} onClick={onMore}>
          {isFetching ? "Loading…" : failed ? "Couldn't load more. Try again" : "Load more"}
        </Button>
      ) : (
        <span>GitHub lists the first 1,000 results. Narrow the search to see the rest.</span>
      )}
    </div>
  );
}
