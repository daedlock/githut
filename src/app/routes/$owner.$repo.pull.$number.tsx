import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { GitPullRequest } from "lucide-react";
import { EmptyState, ErrorState } from "@/app/components/PageState";
import { Container } from "@/app/components/ui/Container";
import { MetadataSkeleton } from "@/app/components/ui/MetadataSkeleton";
import { PrShellHeader } from "@/app/features/pulls/components/PrShellHeader";
import { PrSidebar } from "@/app/features/pulls/components/PrSidebar";
import { prDetailQueryOptions, useFullPr, usePrReviews } from "@/app/features/pulls/hooks";

export const Route = createFileRoute("/$owner/$repo/pull/$number")({
  parseParams: (raw) => ({ number: Number(raw.number) }),
  // GitHub's `/pull/:n/files` (now also `/changes`) is our review view.
  beforeLoad: ({ location, params }) => {
    if (/\/(?:files|changes)\/?$/.test(location.pathname))
      throw redirect({ to: "/$owner/$repo/pr/$number", params, replace: true });
  },
  loader: ({ context, params }) => {
    if (!Number.isFinite(params.number)) return;
    void context.queryClient.prefetchQuery(
      prDetailQueryOptions(params.owner, params.repo, params.number),
    );
  },
  component: PrDetailLayout,
});

function PrDetailLayout() {
  const { owner, repo, number } = Route.useParams();
  const prQuery = useFullPr(owner, repo, number);
  const reviewsQuery = usePrReviews(owner, repo, number);
  const pr = prQuery.data;

  if (!Number.isSafeInteger(number) || number <= 0) {
    return (
      <Container className="py-10">
        <EmptyState
          icon={GitPullRequest}
          title="Pull request not found"
          description="This address doesn't contain a pull request number."
        />
      </Container>
    );
  }
  if (!pr && prQuery.isError) {
    return (
      <Container className="py-10">
        <ErrorState
          title="Couldn't load this pull request"
          error={prQuery.error}
          onRetry={() => void prQuery.refetch()}
        />
      </Container>
    );
  }

  return (
    <div data-pr-shell className="contents">
      <PrShellHeader owner={owner} repo={repo} number={number} />

      {/* Two columns in wide islands; the sidebar stacks below the page in narrow ones. */}
      <Container className="py-6">
        <div className="flex flex-col gap-6 @4xl/pane:flex-row @4xl/pane:gap-8">
          <div className="min-w-0 flex-1">
            <Outlet />
          </div>

          <aside className="w-full shrink-0 @4xl/pane:w-72">
            <div className="@4xl/pane:sticky @4xl/pane:top-16">
              {pr ? (
                <PrSidebar
                  key={`${owner}/${repo}/${number}`}
                  owner={owner}
                  repo={repo}
                  pr={pr}
                  reviews={reviewsQuery.data ?? []}
                />
              ) : (
                <MetadataSkeleton />
              )}
            </div>
          </aside>
        </div>
      </Container>
    </div>
  );
}
