import { GitCommit } from "lucide-react";
import { useMemo } from "react";
import { EmptyState, ErrorState } from "@/app/components/PageState";
import { CommitRow } from "@/app/components/repo/CommitRow";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import { useFullPr, usePrCommits } from "@/app/features/pulls/hooks";
import { useCommitChecks } from "@/app/hooks/useRepoCommits";
import { formatFullDate, groupByDay } from "@/app/lib/time";

export type PrCommitsPageProps = {
  owner: string;
  repo: string;
  number: number;
};

const NONE: never[] = [];

export function PrCommitsPage({ owner, repo, number }: PrCommitsPageProps) {
  const query = usePrCommits(owner, repo, number);
  const total = useFullPr(owner, repo, number).data?.commits ?? 0;
  const commits = query.data ?? NONE;
  const shas = useMemo(() => commits.map((commit) => commit.sha), [commits]);
  const checks = useCommitChecks(owner, repo, shas);
  // The order GitHub lists them in, which is the order they were applied.
  const days = useMemo(
    () => groupByDay(commits, (commit) => commit.commit.committer.date),
    [commits],
  );

  if (query.isPending) return <CommitsSkeleton />;
  if (!query.data)
    return (
      <ErrorState
        title="Couldn't load the commits"
        error={query.error}
        onRetry={() => void query.refetch()}
      />
    );
  if (commits.length === 0)
    return (
      <EmptyState
        icon={GitCommit}
        title="No commits"
        description="The branch has nothing its base doesn't have already."
      />
    );

  return (
    <div className="flex flex-col gap-4">
      {total > commits.length && (
        <p className="rounded-lg bg-muted px-4 py-2.5 text-ui text-muted-foreground">
          Showing the first {commits.length.toLocaleString()} of {total.toLocaleString()} commits.
          GitHub doesn't list more than 250 for a pull request.
        </p>
      )}
      {days.map((day) => (
        <section key={day.key} aria-labelledby={`commits-${day.key}`}>
          <h2
            id={`commits-${day.key}`}
            className="sticky top-0 z-30 flex items-baseline gap-2 bg-background px-3 py-1.5 text-caption font-medium text-muted-foreground"
          >
            {formatFullDate(day.iso)}
            <span className="font-normal tabular-nums">{day.items.length}</span>
          </h2>
          <div className="flex flex-col gap-1">
            {day.items.map((commit) => (
              <CommitRow
                key={commit.sha}
                commit={commit}
                owner={owner}
                repo={repo}
                checks={checks[commit.sha]}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function CommitsSkeleton() {
  return (
    <SkeletonGroup label="Loading commits" className="skeleton-fade flex flex-col gap-1">
      {[45, 60, 52, 70, 40].map((width) => (
        <div key={width} className="flex items-start gap-3 px-3 py-2.5">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <Skeleton className="h-3.5" style={{ width: `${width}%` }} />
            <Skeleton className="h-3 w-40" />
          </div>
          <Skeleton className="h-5 w-16" />
        </div>
      ))}
    </SkeletonGroup>
  );
}
