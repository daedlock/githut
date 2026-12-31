import { describe, expect, test } from "bun:test";
import type { Review } from "@/app/features/pulls/schemas";
import { aggregateReviews, latestReviewByUser, resolveReviewDecision } from "./reviewDecision";

const reviews = (...entries: [string, string][]) =>
  entries.map(([login, state], id) => ({ id, state, user: { login } })) as unknown as Review[];

describe("latestReviewByUser", () => {
  test("a later comment keeps the earlier opinion", () => {
    expect(latestReviewByUser(reviews(["ann", "APPROVED"], ["ann", "COMMENTED"])).get("ann")).toBe(
      "APPROVED",
    );
    expect(aggregateReviews(reviews(["ann", "CHANGES_REQUESTED"], ["ann", "COMMENTED"]))).toBe(
      "changes_requested",
    );
  });

  test("a newer opinion replaces the older one", () => {
    expect(aggregateReviews(reviews(["ann", "CHANGES_REQUESTED"], ["ann", "APPROVED"]))).toBe(
      "approved",
    );
  });

  test("a dismissal clears the reviewer's earlier opinion", () => {
    const list = reviews(["ann", "APPROVED"], ["ann", "DISMISSED"]);
    expect(latestReviewByUser(list).has("ann")).toBe(false);
    expect(aggregateReviews(list)).toBeNull();
  });

  test("pending reviews and deleted users don't count", () => {
    const list = [
      ...reviews(["ann", "PENDING"]),
      { id: 9, state: "APPROVED", user: null } as unknown as Review,
    ];
    expect(latestReviewByUser(list).size).toBe(0);
  });

  test("one blocking reviewer outweighs approvals", () => {
    expect(aggregateReviews(reviews(["ann", "APPROVED"], ["bob", "CHANGES_REQUESTED"]))).toBe(
      "changes_requested",
    );
  });
});

test("GitHub's decision wins over the computed one", () => {
  expect(resolveReviewDecision("REVIEW_REQUIRED", "approved")).toBe("review_required");
  expect(resolveReviewDecision(null, "approved")).toBe("approved");
});
