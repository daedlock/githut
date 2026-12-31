import { Container } from "@/app/components/ui/Container";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import { PrHeader } from "@/app/features/pulls/components/PrHeader";
import { PrSubTabs } from "@/app/features/pulls/components/PrSubTabs";
import { useFullPr } from "@/app/features/pulls/hooks";

/**
 * The pull request's title and its Conversation / Commits / Checks / Files
 * tabs. It reads its own data, so every page about a pull request, including
 * the diff, renders the same shell from `{owner, repo, number}`.
 */
export function PrShellHeader({
  owner,
  repo,
  number,
}: {
  owner: string;
  repo: string;
  number: number;
}) {
  const pr = useFullPr(owner, repo, number).data;

  return (
    <>
      <Container className="pt-5 pb-4 @3xl/pane:pt-6">
        {pr ? (
          // Keyed, so a title being edited never carries over to another pull request.
          <PrHeader key={`${owner}/${repo}/${number}`} owner={owner} repo={repo} pr={pr} />
        ) : (
          <PrHeaderSkeleton />
        )}
      </Container>

      <div className="sticky top-0 z-30 border-b border-border bg-background">
        <Container>
          <PrSubTabs
            owner={owner}
            repo={repo}
            number={number}
            counts={{
              conversation: pr ? pr.comments + pr.review_comments : undefined,
              commits: pr?.commits,
              files: pr?.changed_files,
            }}
            changeStats={pr ? { additions: pr.additions, deletions: pr.deletions } : undefined}
          />
        </Container>
      </div>
    </>
  );
}

function PrHeaderSkeleton() {
  return (
    <SkeletonGroup label="Loading pull request" className="skeleton-fade">
      <Skeleton className="mb-4 h-4 w-28" />
      <Skeleton className="mb-3 h-7 w-3/4" />
      <div className="mb-2 flex items-center gap-2">
        <Skeleton className="h-5 w-16 rounded-full" />
        <Skeleton className="h-4 w-60" />
      </div>
      <Skeleton className="h-3 w-48" />
    </SkeletonGroup>
  );
}
