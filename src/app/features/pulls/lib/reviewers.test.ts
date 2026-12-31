import { expect, test } from "bun:test";
import { reviewersOf } from "@/app/features/pulls/lib/reviewers";
import type { PullRequest, Review } from "@/app/features/pulls/schemas";

const user = (login: string) => ({ login, avatar_url: "" });
const pr = (...requested: string[]) =>
  ({ user: user("author"), requested_reviewers: requested.map(user) }) as unknown as PullRequest;
const review = (login: string, state: string, at: number) =>
  ({ user: user(login), state, submitted_at: `2026-01-0${at}T00:00:00Z` }) as unknown as Review;

test("people still to answer come first, with what they last said", () => {
  const people = reviewersOf(pr("ann"), [
    review("bob", "APPROVED", 1),
    review("ann", "CHANGES_REQUESTED", 2),
  ]);
  expect(people.map((p) => [p.login, p.state, p.requested])).toEqual([
    ["ann", "CHANGES_REQUESTED", true],
    ["bob", "APPROVED", false],
  ]);
});

test("a later comment keeps the verdict; the author and unsent reviews don't count", () => {
  const people = reviewersOf(pr(), [
    review("bob", "COMMENTED", 2),
    review("bob", "APPROVED", 1),
    review("author", "COMMENTED", 3),
    review("cat", "PENDING", 4),
  ]);
  expect(people.map((p) => [p.login, p.state])).toEqual([["bob", "APPROVED"]]);
});
