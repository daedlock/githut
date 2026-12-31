import { createFileRoute } from "@tanstack/react-router";
import { IssueListPage } from "@/app/features/issues/IssueListPage";
import { prefetchIssueList } from "@/app/features/issues/list";
import { issueSearchSchema, resolveListFilters } from "@/app/features/issues/search";

export const Route = createFileRoute("/$owner/$repo/issues/")({
  validateSearch: issueSearchSchema,
  loaderDeps: ({ search }) => search,
  loader: ({ context, params, deps }) => {
    void prefetchIssueList(
      context.queryClient,
      params.owner,
      params.repo,
      resolveListFilters(deps),
    );
  },
  component: IssueListRoute,
});

function IssueListRoute() {
  const { owner, repo } = Route.useParams();
  return (
    <IssueListPage key={`${owner}/${repo}`} owner={owner} repo={repo} search={Route.useSearch()} />
  );
}
