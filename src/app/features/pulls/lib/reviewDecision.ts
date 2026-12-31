import type { Review, ReviewState } from "@/app/features/pulls/schemas";

// ─── Review decision ───────────────────────────────────────────────────────
//
// GitHub's `reviewDecision` is the answer where we have it. It is null on
// repositories that don't require reviews, so this module works it out from
// the review list: one opinion per reviewer, and only an approval, a request
// for changes or a dismissal can change that opinion.

export type ReviewDecision =
  | "approved"
  | "changes_requested"
  | "review_required"
  | "commented"
  | null;

export function aggregateReviews(reviews: Review[]): ReviewDecision {
  const values = [...latestReviewByUser(reviews).values()];
  if (values.includes("CHANGES_REQUESTED")) return "changes_requested";
  if (values.includes("APPROVED")) return "approved";
  if (values.includes("COMMENTED")) return "commented";
  return null;
}

/** GitHub's own decision when it has one, else the one the reviews add up to. */
export function resolveReviewDecision(
  decision: string | null | undefined,
  fallback: ReviewDecision,
): ReviewDecision {
  switch (decision) {
    case "APPROVED":
      return "approved";
    case "CHANGES_REQUESTED":
      return "changes_requested";
    case "REVIEW_REQUIRED":
      return "review_required";
    default:
      return fallback;
  }
}

type ReviewLike = {
  user: { login: string } | null;
  state: string;
  submitted_at?: string | null;
};

/**
 * Each reviewer's standing opinion. A later comment leaves an approval or a
 * request for changes in place; a dismissal clears it. Pending reviews aren't
 * submitted yet, so they don't count.
 */
export function latestReviewByUser(reviews: readonly ReviewLike[]): Map<string, ReviewState> {
  const out = new Map<string, ReviewState>();
  for (const { user, state } of reviews) {
    if (!user) continue;
    if (state === "DISMISSED") out.delete(user.login);
    else if (state === "APPROVED" || state === "CHANGES_REQUESTED") out.set(user.login, state);
    else if (state === "COMMENTED" && !out.has(user.login)) out.set(user.login, state);
  }
  return out;
}
