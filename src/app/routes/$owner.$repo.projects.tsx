import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense } from "react";

const ProjectsDirectory = lazy(() =>
  import("@/app/features/projects/ProjectsDirectory").then((m) => ({
    default: m.ProjectsDirectory,
  })),
);

export const Route = createFileRoute("/$owner/$repo/projects")({ component: RepositoryProjects });

function RepositoryProjects() {
  const { owner, repo } = Route.useParams();
  return (
    <Suspense fallback={null}>
      <ProjectsDirectory repository={{ owner, repo }} />
    </Suspense>
  );
}
