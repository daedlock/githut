import { createFileRoute, redirect } from "@tanstack/react-router";

/** GitHub's own address for your pull requests. */
export const Route = createFileRoute("/pulls")({
  beforeLoad: () => {
    throw redirect({ to: "/", search: { view: "work" }, replace: true });
  },
});
