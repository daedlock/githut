import { createFileRoute } from "@tanstack/react-router";
import { RefRedirect } from "@/app/components/shell/RefRedirect";

export const Route = createFileRoute("/$owner/$repo/commits_/$")({
  component: function RepoRef() {
    const { owner, repo, _splat } = Route.useParams();
    return <RefRedirect owner={owner} repo={repo} view="commits" tail={_splat ?? ""} />;
  },
});
