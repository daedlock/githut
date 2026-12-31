import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { ReleasePage } from "@/app/components/repo/ReleasePage";

export const Route = createFileRoute("/$owner/$repo/releases/tag/$tag")({
  validateSearch: z.object({
    /** Which release, when a draft shares its tag with another one. */
    id: z.number().int().positive().optional().catch(undefined),
  }),
  component: function RepoRelease() {
    const { owner, repo, tag } = Route.useParams();
    const { id } = Route.useSearch();
    return <ReleasePage owner={owner} repo={repo} tag={tag} id={id} />;
  },
});
