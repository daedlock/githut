import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { NewRepoPage } from "@/app/components/repo/NewRepoPage";

export const Route = createFileRoute("/new")({
  validateSearch: z.object({
    owner: z.string().optional(),
    /** `owner/name` of a template repository to start from. */
    template: z.string().optional(),
  }),
  component: function NewRepository() {
    const { owner, template } = Route.useSearch();
    return <NewRepoPage key={template} owner={owner} template={template} />;
  },
});
