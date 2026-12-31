import { createFileRoute, redirect } from "@tanstack/react-router";
import { z } from "zod";
import { SEARCH_TYPES } from "@/app/features/search/query";
import { SearchPage } from "@/app/features/search/SearchPage";
import { useAuthStore } from "@/app/stores/auth";

const searchSchema = z.object({
  type: z.enum(SEARCH_TYPES).optional().catch(undefined),
  q: z.coerce.string().optional().catch(undefined),
  sort: z.string().optional().catch(undefined),
  /** Page of results, from 1. GitHub stops at 1,000 results. */
  p: z.coerce.number().int().min(2).max(40).optional().catch(undefined),
});

export const Route = createFileRoute("/search")({
  validateSearch: searchSchema,
  beforeLoad: () => {
    if (!useAuthStore.getState().token) throw redirect({ to: "/login" });
  },
  component: () => <SearchPage {...Route.useSearch()} />,
});
