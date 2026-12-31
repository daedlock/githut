import { createFileRoute } from "@tanstack/react-router";
import { ReleasePage } from "@/app/components/repo/ReleasePage";

export const Route = createFileRoute("/$owner/$repo/releases/tag/$tag")({
  component: function RepoRelease() {
    const { owner, repo, tag } = Route.useParams();
    return <ReleasePage owner={owner} repo={repo} tag={tag} />;
  },
});
