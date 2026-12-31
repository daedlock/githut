import { createFileRoute, redirect } from "@tanstack/react-router";
import { z } from "zod";

/** GitHub's own address for the Inbox. */
export const Route = createFileRoute("/notifications")({
  validateSearch: z.object({ q: z.coerce.string().optional().catch(undefined) }),
  beforeLoad: ({ search }) => {
    throw redirect({ to: "/", search: { q: search.q }, replace: true });
  },
});
