import { latestReviewByUser } from "@/app/features/pulls/lib/reviewDecision";
import type { PullRequest, Review, ReviewState } from "@/app/features/pulls/schemas";

export type Reviewer = {
  login: string;
  avatar_url: string;
  /** What their review stands at; null before the first one. */
  state: ReviewState | null;
  /** Asked, and not answered since. */
  requested: boolean;
};

/** Everyone asked for a review or who gave one. People still to answer come first. */
export function reviewersOf(pr: PullRequest, reviews: Review[]): Reviewer[] {
  const chronological = reviews
    .filter((review) => review.state !== "PENDING")
    .sort((a, b) => (a.submitted_at ?? "").localeCompare(b.submitted_at ?? ""));
  const standing = latestReviewByUser(chronological);
  const people = new Map<string, Reviewer>();
  for (const { login, avatar_url } of pr.requested_reviewers)
    people.set(login, { login, avatar_url, state: standing.get(login) ?? null, requested: true });
  for (const { user } of chronological) {
    // The author's own replies arrive as reviews too.
    if (!user || user.login === pr.user?.login || people.has(user.login)) continue;
    people.set(user.login, {
      login: user.login,
      avatar_url: user.avatar_url,
      state: standing.get(user.login) ?? null,
      requested: false,
    });
  }
  return [...people.values()];
}
