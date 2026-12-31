import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { BranchesPage } from "@/app/components/repo/BranchesPage";

export const Route = createFileRoute("/$owner/$repo/branches")({
  validateSearch: z.object({
    group: z.enum(["yours", "active", "stale", "all"]).optional().catch(undefined),
    q: z.string().optional(),
  }),
  component: function RepoBranches() {
    const { owner, repo } = Route.useParams();
    const { group, q } = Route.useSearch();
    const navigate = Route.useNavigate();
    return (
      <BranchesPage
        owner={owner}
        repo={repo}
        group={group ?? "active"}
        query={q ?? ""}
        onChange={(next) =>
          void navigate({ search: (prev) => ({ ...prev, ...next }), replace: true })
        }
      />
    );
  },
});
