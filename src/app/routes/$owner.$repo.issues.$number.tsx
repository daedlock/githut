import { createFileRoute } from "@tanstack/react-router";
import { issueCommentsQueryOptions, issueDetailQueryOptions } from "@/app/features/issues/hooks";
import { IssuePage } from "@/app/features/issues/IssuePage";

export const Route = createFileRoute("/$owner/$repo/issues/$number")({
  parseParams: (raw) => ({ number: Number(raw.number) }),
  loader: ({ context, params: { owner, repo, number } }) => {
    if (!Number.isSafeInteger(number) || number <= 0) return;
    void context.queryClient.prefetchQuery(issueDetailQueryOptions(owner, repo, number));
    void context.queryClient.prefetchQuery(issueCommentsQueryOptions(owner, repo, number));
  },
  component: IssueDetailRoute,
});

function IssueDetailRoute() {
  const { owner, repo, number } = Route.useParams();
  // A key, so an open editor never carries over to the next issue.
  return <IssuePage key={`${owner}/${repo}/${number}`} owner={owner} repo={repo} number={number} />;
}
