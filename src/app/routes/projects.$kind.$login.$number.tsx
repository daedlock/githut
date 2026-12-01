import { createFileRoute, notFound, redirect } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import { z } from "zod";
import { ProjectStates } from "@/app/features/projects/components/ProjectStates";
import type { OwnerKind } from "@/app/features/projects/data/types";
import { useAuthStore } from "@/app/stores/auth";

const Search = z.object({
  view: z.coerce.string().optional(),
  item: z.string().optional(),
  f: z.string().optional(),
  fields: z.string().optional(),
  q: z.string().optional(),
  archived: z.coerce.boolean().optional(),
});

export const Route = createFileRoute("/projects/$kind/$login/$number")({
  beforeLoad: ({ params }) => {
    if (!useAuthStore.getState().token) throw redirect({ to: "/login" });
    if (!["users", "orgs"].includes(params.kind) || !/^\d+$/.test(params.number)) throw notFound();
  },
  validateSearch: Search,
  component: Page,
});

// Projects load on demand: pages elsewhere in the app don't pay for them.
const ProjectPage = lazy(() =>
  import("@/app/features/projects/ProjectPage").then((m) => ({ default: m.ProjectPage })),
);

function Page() {
  const p = Route.useParams();
  const search = Route.useSearch();
  return (
    <Suspense fallback={<ProjectStates.Loading layout="TABLE_LAYOUT" />}>
      <ProjectPage
        key={`${p.kind}/${p.login}/${p.number}`}
        kind={p.kind as OwnerKind}
        login={p.login}
        number={Number(p.number)}
        search={search}
      />
    </Suspense>
  );
}
