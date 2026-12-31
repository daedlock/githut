import { createFileRoute } from "@tanstack/react-router";
import { RefRedirect } from "@/app/components/shell/RefRedirect";

export const Route = createFileRoute("/$owner/$repo/tree/$")({
  component: function RepoRef() {
    const { owner, repo, _splat } = Route.useParams();
    return <RefRedirect owner={owner} repo={repo} view="tree" tail={_splat ?? ""} />;
  },
});
