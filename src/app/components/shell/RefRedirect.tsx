import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";

import { ErrorState } from "@/app/components/PageState";
import { Container } from "@/app/components/ui/Container";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import { type RefView, refPageHref } from "@/app/lib/githubUrl";
import { resolveRefQueryOptions } from "@/app/lib/resolveRef";

/**
 * GitHub-shaped URLs (`/blob/<ref>/<path>`) land here: only the repository
 * knows where a branch name with slashes ends, so look it up, then open the
 * file in Code.
 */
export function RefRedirect({
  owner,
  repo,
  view,
  tail,
}: {
  owner: string;
  repo: string;
  view: RefView;
  tail: string;
}) {
  const hash = useLocation({ select: (l) => l.hash });
  const { data, error, refetch } = useQuery(
    resolveRefQueryOptions(useQueryClient(), owner, repo, tail),
  );
  const navigate = useNavigate();
  const target = data && refPageHref(`${owner}/${repo}`, view, data, hash && `#${hash}`);
  useEffect(() => {
    if (target) void navigate({ href: target, replace: true });
  }, [navigate, target]);

  if (error)
    return <ErrorState title="Couldn't open this link" error={error} onRetry={() => refetch()} />;
  return (
    <Container>
      <SkeletonGroup label="Finding the branch" className="flex flex-col gap-2 py-4">
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-4 w-1/2" />
      </SkeletonGroup>
    </Container>
  );
}
