import { createFileRoute, Link } from "@tanstack/react-router";
import { GitCommitHorizontal } from "lucide-react";
import { useMemo } from "react";
import { z } from "zod";
import { EmptyState, ErrorState } from "@/app/components/PageState";
import { CommitFilterBar } from "@/app/components/repo/CommitFilterBar";
import { CommitRow } from "@/app/components/repo/CommitRow";
import { LoadMore } from "@/app/components/repo/LoadMore";
import { RefPicker } from "@/app/components/repo/RefPicker";
import { Button } from "@/app/components/ui/button";
import { Container } from "@/app/components/ui/Container";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import { useVisibleSignal } from "@/app/features/activity/visibleSignal";
import { useListNavigation } from "@/app/hooks/useListNavigation";
import { repoQueryOptions, useRepo } from "@/app/hooks/useRepo";
import {
  type CommitFilters,
  useCommitChecks,
  useCommitCount,
  useInfiniteRepoCommits,
} from "@/app/hooks/useRepoCommits";
import { track } from "@/app/lib/analytics";
import { errorStatus } from "@/app/lib/github/errors";
import { formatFullDate, groupByDay } from "@/app/lib/time";

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional()
  .catch(undefined);

const commitsSearchSchema = z.object({
  branch: z.string().optional(),
  author: z.string().optional(),
  path: z.string().optional(),
  since: day,
  until: day,
});

export const Route = createFileRoute("/$owner/$repo/commits/")({
  validateSearch: commitsSearchSchema,
  loader: ({ context, params }) => {
    void context.queryClient.prefetchQuery(repoQueryOptions(params.owner, params.repo));
  },
  component: CommitsPage,
});

function CommitsPage() {
  const { owner, repo } = Route.useParams();
  const { branch: searchBranch, author, path, since, until } = Route.useSearch();
  const navigate = Route.useNavigate();
  const repoQuery = useRepo(owner, repo);
  const defaultBranch = repoQuery.data?.default_branch;
  const branch = searchBranch ?? defaultBranch;
  const filters: CommitFilters = { author, path, since, until };
  const filtered = !!(author || path || since || until);
  const commitsQuery = useInfiniteRepoCommits(owner, repo, branch, filters);
  const count = useCommitCount(owner, repo, branch, filters);
  const head = commitsQuery.data?.pages[0]?.[0];
  useVisibleSignal(
    "/" +
      owner +
      "/" +
      repo +
      "/commits?branch=" +
      encodeURIComponent(JSON.stringify(searchBranch ?? "")),
    // A filtered list says nothing about how far the branch has been read.
    filtered ? undefined : head?.sha,
    Date.parse(head?.commit.committer.date ?? "") || 0,
    commitsQuery.dataUpdatedAt,
  );
  const commits = useMemo(() => commitsQuery.data?.pages.flat() ?? [], [commitsQuery.data]);
  // GitHub orders by commit date, so grouping by it keeps each day in one piece.
  const grouped = useMemo(() => groupByDay(commits, (c) => c.commit.committer.date), [commits]);
  const shas = useMemo(() => commits.map((c) => c.sha), [commits]);
  const checks = useCommitChecks(owner, repo, shas);
  useListNavigation(!commitsQuery.isPending && !commitsQuery.isError);

  const setFilters = (next: CommitFilters) =>
    void navigate({ search: (prev) => ({ ...prev, ...next }), replace: true });
  const clear = () =>
    setFilters({ author: undefined, path: undefined, since: undefined, until: undefined });
  const error = commitsQuery.error ?? (branch ? null : repoQuery.error);

  return (
    <Container className="flex flex-col gap-3 py-6">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-1 text-title font-medium">Commits</h1>
        {count.data !== undefined && (
          <span className="font-mono text-caption text-muted-foreground tabular-nums">
            {count.data.toLocaleString()}
          </span>
        )}
        <div className="ml-auto">
          <RefPicker
            owner={owner}
            repo={repo}
            value={branch}
            defaultBranch={defaultBranch}
            onChange={(next) => {
              track("branch_changed", { surface: "commits", default: next === defaultBranch });
              void navigate({
                search: (prev) => ({ ...prev, branch: next === defaultBranch ? undefined : next }),
              });
            }}
          />
        </div>
      </div>
      <CommitFilterBar owner={owner} repo={repo} filters={filters} onChange={setFilters} />

      {error && !commitsQuery.data ? (
        errorStatus(error) === 409 ? (
          <EmptyState
            icon={GitCommitHorizontal}
            title="No commits yet"
            description="Nothing has been pushed to this repository."
            className="py-16"
          />
        ) : errorStatus(error) === 404 && branch ? (
          <EmptyState
            icon={GitCommitHorizontal}
            title={`${branch} isn't a branch or tag here`}
            description="It may have been deleted or renamed."
            action={
              <Button asChild size="sm" variant="secondary">
                <Link to="/$owner/$repo/commits" params={{ owner, repo }}>
                  Show the default branch
                </Link>
              </Button>
            }
            className="py-16"
          />
        ) : (
          <ErrorState
            title="Couldn't load commits"
            error={error}
            onRetry={() => void (branch ? commitsQuery.refetch() : repoQuery.refetch())}
            className="py-16"
          />
        )
      ) : commitsQuery.isPending ? (
        <CommitListSkeleton />
      ) : grouped.length === 0 ? (
        <EmptyState
          icon={GitCommitHorizontal}
          title={filtered ? "No commits match these filters" : "No commits yet"}
          description={
            filtered ? "Authors are matched by GitHub username or commit email." : undefined
          }
          action={
            filtered && (
              <Button size="sm" variant="secondary" onClick={clear}>
                Clear filters
              </Button>
            )
          }
          className="py-16"
        />
      ) : (
        <div className="-mx-3 flex flex-col">
          {grouped.map((group) => (
            <section key={group.key} aria-label={formatFullDate(group.iso)}>
              <DayHeader iso={group.iso} count={group.items.length} />
              {group.items.map((commit) => (
                <CommitRow
                  key={commit.sha}
                  commit={commit}
                  owner={owner}
                  repo={repo}
                  checks={checks[commit.sha]}
                />
              ))}
            </section>
          ))}
        </div>
      )}

      <LoadMore
        query={commitsQuery}
        label="Load older commits"
        failure="Couldn't load older commits."
      />
    </Container>
  );
}

function DayHeader({ iso, count }: { iso: string; count: number }) {
  return (
    <div className="flex items-baseline gap-2 px-3 pt-4 pb-1">
      <span className="text-caption font-medium text-muted-foreground">{formatFullDate(iso)}</span>
      <span className="tabular-nums text-micro text-muted-foreground">{count}</span>
    </div>
  );
}

const COMMIT_SKELETON_WIDTHS = ["45%", "56%", "67%", "78%", "49%", "60%", "71%", "82%"] as const;

function CommitListSkeleton() {
  return (
    <SkeletonGroup label="Loading commits" className="skeleton-fade flex flex-col gap-1 pt-4">
      {COMMIT_SKELETON_WIDTHS.map((width) => (
        <div key={width} className="flex items-start gap-3 px-3 py-2.5">
          <div className="min-w-0 flex-1 flex flex-col gap-1.5">
            <Skeleton className="h-3.5" style={{ width }} />
            <Skeleton className="h-3 w-40" />
          </div>
          <Skeleton className="h-5 w-16" />
        </div>
      ))}
    </SkeletonGroup>
  );
}
