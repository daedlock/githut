import { Play, SearchX, ToggleLeft } from "lucide-react";
import { useMemo } from "react";
import { EmptyState, ErrorState } from "@/app/components/PageState";
import { Button } from "@/app/components/ui/button";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import { useListNavigation } from "@/app/hooks/useListNavigation";
import { useActionsEnabled, useRunCount, useWorkflowRuns } from "../hooks";
import { formatRunCount, plural } from "../lib/format";
import {
  emptyTailPages,
  hasFilters,
  hidesSkipped,
  listRuns,
  type RunsSearch,
  toFilters,
} from "../lib/runFilters";
import { NowTicker } from "../lib/useNow";
import { useSentinel } from "../lib/useSentinel";
import type { Workflow } from "../schemas";
import { QueryError } from "./Notice";
import { RunFilters } from "./RunFilters";
import { RunRow } from "./RunRow";
import { WorkflowHeader } from "./WorkflowHeader";

const MAX_EMPTY_PAGES = 5;
/** GitHub serves no more runs than this once anything is filtered. */
const FILTERED_CAP = 1_000;

export function RunList({
  owner,
  repo,
  search,
  workflows,
  onChange,
}: {
  owner: string;
  repo: string;
  search: RunsSearch;
  workflows: Workflow[] | undefined;
  onChange: (search: Partial<RunsSearch>) => void;
}) {
  const filters = toFilters(search);
  const query = useWorkflowRuns(owner, repo, filters);
  const total = useRunCount(owner, repo, filters).data;
  const hiding = hidesSkipped(search);
  const skipped = useRunCount(owner, repo, { ...filters, status: "skipped" }, !search.status).data;
  const pages = query.data?.pages;
  const { runs, hidden } = useMemo(() => listRuns(pages ?? [], hiding), [pages, hiding]);
  const loaded = runs.length + hidden;
  const stuck = emptyTailPages(pages ?? [], hiding) >= MAX_EMPTY_PAGES;
  const more = useSentinel(
    query.hasNextPage && !query.isFetching && !query.isError && !stuck,
    () => void query.fetchNextPage(),
  );
  useListNavigation(runs.length > 0);

  const workflow = workflows?.find((w) => w.id === search.workflow);
  const filtered = hasFilters(search);
  const nothing = !!pages && !loaded && !query.hasNextPage;
  const enabled = useActionsEnabled(owner, repo, nothing && !filtered).data;
  // Exact or not, the skipped total is never less than what was left out here.
  const skippedCount = Math.max(skipped ?? 0, hidden);

  return (
    <NowTicker enabled={runs.some((run) => run.status === "in_progress")}>
      <div className="flex min-w-0 flex-col gap-3">
        <WorkflowHeader
          key={search.workflow ?? "all"}
          owner={owner}
          repo={repo}
          workflow={workflow}
          title={
            workflow?.name ?? (search.workflow && workflows ? "Deleted workflow" : "All workflows")
          }
          count={
            total === undefined
              ? null
              : `${formatRunCount(total, filtered || !!search.workflow)} ${total === 1 ? "run" : "runs"}`
          }
          runs={runs}
          branch={search.branch}
        />
        <RunFilters owner={owner} repo={repo} search={search} onChange={onChange} />
        {!search.status && skippedCount > 0 ? (
          <p className="flex items-center gap-1 px-4 text-ui text-muted-foreground">
            <span className="tabular-nums">
              {formatRunCount(skippedCount, true)} skipped {hiding ? "hidden" : "shown"}
            </span>
            <Button
              size="xs"
              variant="ghost"
              onClick={() => onChange({ skipped: hiding || undefined })}
            >
              {hiding ? "Show" : "Hide"}
            </Button>
          </p>
        ) : null}
        {query.isError && pages ? (
          <QueryError
            title={
              query.isFetchNextPageError
                ? "Couldn't load more runs."
                : "Couldn't check for new runs. These are the last ones received."
            }
            error={query.error}
            onRetry={() =>
              void (query.isFetchNextPageError ? query.fetchNextPage() : query.refetch())
            }
          />
        ) : null}
        {query.isPending ? (
          <RunListSkeleton label="Loading workflow runs" />
        ) : !pages ? (
          <ErrorState
            title="Couldn't load the runs"
            error={query.error}
            onRetry={() => void query.refetch()}
          />
        ) : nothing ? (
          enabled === false ? (
            <EmptyState
              icon={ToggleLeft}
              title="Actions is turned off here"
              description="An admin can turn it on in the repository's settings."
              action={
                <Button asChild size="sm" variant="secondary">
                  <a
                    href={`https://github.com/${owner}/${repo}/settings/actions`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open settings on GitHub
                  </a>
                </Button>
              }
            />
          ) : filtered ? (
            <EmptyState
              icon={SearchX}
              title="No runs match"
              description="No run of this workflow fits every filter."
              action={
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    onChange({
                      status: undefined,
                      branch: undefined,
                      event: undefined,
                      actor: undefined,
                    })
                  }
                >
                  Clear filters
                </Button>
              }
            />
          ) : workflows?.length === 0 ? (
            <EmptyState
              icon={Play}
              title="No workflows yet"
              description="Add a YAML file to .github/workflows on the default branch and its runs show up here."
            />
          ) : (
            <EmptyState
              icon={Play}
              title="No runs yet"
              description="Runs show up here as soon as something starts one."
            />
          )
        ) : (
          <div className="flex flex-col gap-1">
            {runs.map((run) => (
              <RunRow
                key={run.id}
                owner={owner}
                repo={repo}
                run={run}
                showWorkflow={!search.workflow}
              />
            ))}
            {!runs.length && !query.hasNextPage ? (
              <EmptyState icon={SearchX} title="Every run here was skipped" />
            ) : null}
          </div>
        )}
        <div ref={more} />
        {query.isFetchingNextPage ? (
          <p role="status" className="py-3 text-center text-ui text-muted-foreground">
            Loading more…
          </p>
        ) : stuck && query.hasNextPage ? (
          <p className="flex flex-wrap items-center justify-center gap-2 py-3 text-ui text-muted-foreground">
            The last {plural(MAX_EMPTY_PAGES, "page")} had only skipped runs.
            <Button size="sm" variant="secondary" onClick={() => void query.fetchNextPage()}>
              Keep looking
            </Button>
          </p>
        ) : pages && !query.hasNextPage && loaded >= FILTERED_CAP && (filtered || workflow) ? (
          <p className="py-3 text-center text-ui text-muted-foreground">
            GitHub lists only the latest 1,000 runs of a filtered list. Add a filter to reach older
            ones.
          </p>
        ) : null}
      </div>
    </NowTicker>
  );
}

export function RunListSkeleton({ label }: { label: string }) {
  return (
    <SkeletonGroup label={label} className="skeleton-fade flex flex-col gap-1">
      {[68, 54, 76, 48, 62, 70, 56, 64].map((w) => (
        <div key={w} className="flex items-start gap-3 px-4 py-2.5">
          <Skeleton className="mt-0.5 size-4 shrink-0 rounded-full" />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <Skeleton className="h-4.5" style={{ width: `${w}%` }} />
            <Skeleton className="h-4 w-2/3" />
          </div>
          <Skeleton className="h-4 w-10" />
        </div>
      ))}
    </SkeletonGroup>
  );
}
