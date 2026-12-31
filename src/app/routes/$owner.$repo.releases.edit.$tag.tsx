import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { EditReleasePage } from "@/app/components/repo/ReleaseEditor";

export const Route = createFileRoute("/$owner/$repo/releases/edit/$tag")({
  validateSearch: z.object({
    /** Which release, when a draft shares its tag with another one. */
    id: z.number().int().positive().optional().catch(undefined),
  }),
  component: function RepoEditRelease() {
    const { owner, repo, tag } = Route.useParams();
    const { id } = Route.useSearch();
    return <EditReleasePage owner={owner} repo={repo} tag={tag} id={id} />;
  },
});
