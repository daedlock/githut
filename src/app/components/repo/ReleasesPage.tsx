import { Link } from "@tanstack/react-router";
import { Plus, Tag } from "lucide-react";
import { EmptyState, ErrorState } from "@/app/components/PageState";
import { LoadMore } from "@/app/components/repo/LoadMore";
import { ReleaseCard, ReleaseSkeleton } from "@/app/components/repo/ReleaseCard";
import { Button } from "@/app/components/ui/button";
import { Container } from "@/app/components/ui/Container";
import { useListNavigation } from "@/app/hooks/useListNavigation";
import { useRepo } from "@/app/hooks/useRepo";
import { useRefCounts } from "@/app/hooks/useRepoRefs";
import { useLatestRelease, useReleasePages } from "@/app/hooks/useRepoReleases";

export function ReleasesPage({ owner, repo }: { owner: string; repo: string }) {
  const pages = useReleasePages(owner, repo);
  const { data: latest } = useLatestRelease(owner, repo);
  const { data: counts } = useRefCounts(owner, repo);
  const { data: repoData } = useRepo(owner, repo);
  const canPush = !!repoData?.permissions?.push && !repoData.archived;
  const releases = pages.data?.pages.flatMap((page) => page.releases) ?? [];
  useListNavigation(!pages.isPending);

  return (
    <Container className="flex flex-col gap-4 py-6">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-title font-medium">Releases</h1>
        {!!counts?.releases && (
          <span className="font-mono text-caption text-muted-foreground tabular-nums">
            {counts.releases.toLocaleString()}
          </span>
        )}
        <div className="ml-auto flex items-center gap-2">
          <Button asChild size="sm" variant="ghost">
            <Link to="/$owner/$repo/tags" params={{ owner, repo }}>
              Tags
            </Link>
          </Button>
          {canPush && (
            <Button asChild size="sm">
              <Link to="/$owner/$repo/releases/new" params={{ owner, repo }}>
                <Plus data-icon="inline-start" />
                New release
              </Link>
            </Button>
          )}
        </div>
      </div>
      {pages.isError && !pages.data ? (
        <ErrorState
          title="Couldn't load releases"
          error={pages.error}
          onRetry={() => void pages.refetch()}
          className="py-16"
        />
      ) : pages.isPending ? (
        <>
          <ReleaseSkeleton />
          <ReleaseSkeleton />
        </>
      ) : releases.length === 0 ? (
        <EmptyState
          icon={Tag}
          title="No releases yet"
          description="A release packages a tag with notes and files to download."
          className="py-16"
        />
      ) : (
        releases.map((release) => (
          <ReleaseCard
            key={release.id}
            owner={owner}
            repo={repo}
            release={release}
            isLatest={release.id === latest?.id}
            collapsed
          />
        ))
      )}
      <LoadMore query={pages} label="Load older releases" failure="Couldn't load older releases." />
    </Container>
  );
}
