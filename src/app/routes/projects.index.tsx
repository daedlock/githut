import { createFileRoute, redirect } from "@tanstack/react-router";
import { lazy, Suspense } from "react";

const ProjectsDirectory = lazy(() =>
  import("@/app/features/projects/ProjectsDirectory").then((m) => ({
    default: m.ProjectsDirectory,
  })),
);

import { useAuthStore } from "@/app/stores/auth";

export const Route = createFileRoute("/projects/")({
  beforeLoad: () => {
    if (!useAuthStore.getState().token) throw redirect({ to: "/login" });
  },
  component: () => (
    <Suspense fallback={null}>
      <ProjectsDirectory />
    </Suspense>
  ),
});
