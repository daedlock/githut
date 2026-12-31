import { createFileRoute, redirect } from "@tanstack/react-router";

/** GitHub's own address for your issues. */
export const Route = createFileRoute("/issues")({
  beforeLoad: () => {
    throw redirect({ to: "/", search: { view: "work" }, replace: true });
  },
});
