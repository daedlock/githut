import { createFileRoute } from "@tanstack/react-router";
import { EditReleasePage } from "@/app/components/repo/ReleaseEditor";

export const Route = createFileRoute("/$owner/$repo/releases/edit/$tag")({
  component: function RepoEditRelease() {
    const { owner, repo, tag } = Route.useParams();
    return <EditReleasePage owner={owner} repo={repo} tag={tag} />;
  },
});
