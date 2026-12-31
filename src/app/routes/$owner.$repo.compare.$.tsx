import { createFileRoute } from "@tanstack/react-router";
import { ComparePage } from "@/app/features/pulls/compare/ComparePage";

// `/compare/base...head`, as on GitHub. Branch names keep their slashes, and a
// fork's head is written `owner:branch`.
export const Route = createFileRoute("/$owner/$repo/compare/$")({
  component: Page,
});

function Page() {
  const { owner, repo, _splat } = Route.useParams();
  return <ComparePage key={`${owner}/${repo}`} owner={owner} repo={repo} range={_splat ?? ""} />;
}
