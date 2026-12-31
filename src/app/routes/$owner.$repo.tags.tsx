import { createFileRoute } from "@tanstack/react-router";
import { TagsPage } from "@/app/components/repo/TagsPage";

export const Route = createFileRoute("/$owner/$repo/tags")({
  component: function RepoTags() {
    const { owner, repo } = Route.useParams();
    return <TagsPage key={`${owner}/${repo}`} owner={owner} repo={repo} />;
  },
});
