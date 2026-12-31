import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { NewReleasePage } from "@/app/components/repo/ReleaseEditor";

export const Route = createFileRoute("/$owner/$repo/releases/new")({
  validateSearch: z.object({ tag: z.string().optional() }),
  component: function RepoNewRelease() {
    const { owner, repo } = Route.useParams();
    return <NewReleasePage owner={owner} repo={repo} tag={Route.useSearch().tag} />;
  },
});
