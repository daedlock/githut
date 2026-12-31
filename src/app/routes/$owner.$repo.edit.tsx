import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { EditPage } from "@/app/components/repo/EditPage";

export const Route = createFileRoute("/$owner/$repo/edit")({
  validateSearch: z.object({
    path: z.string().optional(),
    branch: z.string().optional(),
    /** Without one, `path` is edited. */
    action: z.enum(["new", "upload"]).optional(),
  }),
  component: function RepoEdit() {
    const { owner, repo } = Route.useParams();
    const search = Route.useSearch();
    return (
      <EditPage
        key={`${search.action} ${search.branch} ${search.path}`}
        owner={owner}
        repo={repo}
        {...search}
      />
    );
  },
});
