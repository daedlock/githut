import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { pullsQueryOptions } from "@/app/features/pulls/hooks";
import { PrListPage } from "@/app/features/pulls/PrListPage";
import { CHECK_STATES, REVIEW_STATES, searchToFilters } from "@/app/features/pulls/search";

// ─── Search params ─────────────────────────────────────────────────────────

const SORT = ["newest", "oldest", "updated", "comments"] as const;
const STATE = ["open", "merged", "closed", "all"] as const;

const stringArray = z
  .union([z.string(), z.array(z.string())])
  .optional()
  .transform((v) => (v === undefined ? undefined : Array.isArray(v) ? v : [v]));

// The router reads `?q=123` as a number.
const text = z
  .union([z.string(), z.number()])
  .optional()
  .transform((v) => (v === undefined ? undefined : String(v)));

const searchSchema = z.object({
  q: text,
  state: z.enum(STATE).optional().catch(undefined),
  draft: z.enum(["true", "false"]).optional().catch(undefined),
  review: z.enum(REVIEW_STATES).optional().catch(undefined),
  checks: z.enum(CHECK_STATES).optional().catch(undefined),
  author: stringArray,
  label: stringArray,
  reviewer: stringArray,
  requested: stringArray,
  assignee: stringArray,
  base: stringArray,
  excludeAuthor: stringArray,
  excludeLabel: stringArray,
  excludeReviewer: stringArray,
  excludeRequested: stringArray,
  excludeAssignee: stringArray,
  excludeBase: stringArray,
  sort: z.enum(SORT).optional().catch(undefined),
});

export const Route = createFileRoute("/$owner/$repo/pulls/")({
  validateSearch: searchSchema,
  loaderDeps: ({ search }) => search,
  // Non-blocking prefetch. Component shows its own skeleton on cold load.
  loader: ({ context, params, deps }) => {
    void context.queryClient.prefetchInfiniteQuery(
      pullsQueryOptions(params.owner, params.repo, searchToFilters(deps)),
    );
  },
  component: Page,
});

function Page() {
  const { owner, repo } = Route.useParams();
  const search = Route.useSearch();
  return <PrListPage key={`${owner}/${repo}`} owner={owner} repo={repo} search={search} />;
}
