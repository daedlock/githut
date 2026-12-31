import { createFileRoute } from "@tanstack/react-router";
import { NewIssuePage } from "@/app/features/issues/NewIssuePage";
import { newIssueSearchSchema } from "@/app/features/issues/newIssueSearch";

export const Route = createFileRoute("/$owner/$repo/issues/new")({
  validateSearch: newIssueSearchSchema,
  component: NewIssueRoute,
});

function NewIssueRoute() {
  const { owner, repo } = Route.useParams();
  return (
    <NewIssuePage key={`${owner}/${repo}`} owner={owner} repo={repo} search={Route.useSearch()} />
  );
}
