import { createFileRoute, redirect } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import { DirectorySkeleton } from "@/app/features/projects/components/DirectorySkeleton";
import { useAuthStore } from "@/app/stores/auth";

const ProjectsDirectory = lazy(() =>
  import("@/app/features/projects/ProjectsDirectory").then((m) => ({
    default: m.ProjectsDirectory,
  })),
);

export const Route = createFileRoute("/projects/")({
  beforeLoad: () => {
    if (!useAuthStore.getState().token) throw redirect({ to: "/login" });
  },
  component: () => (
    <Suspense fallback={<DirectorySkeleton />}>
      <ProjectsDirectory />
    </Suspense>
  ),
});
