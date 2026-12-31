import { describe, expect, test } from "bun:test";
import {
  isReplyOnlyReview,
  mergeTimeline,
  threadsByReview,
} from "@/app/features/pulls/lib/mergeTimeline";
import { appendQuote } from "@/app/features/pulls/lib/quote";
import type { ReviewThread } from "@/app/features/pulls/review/threads";
import type { IssueCommentOnPr, Review, TimelineEvent } from "@/app/features/pulls/schemas";

const commit = (sha: string, date: string, login: string | null = null) => ({
  sha,
  commit: { author: { name: "Daniil", date: "2020-01-01" }, committer: { date }, message: sha },
  author: login ? { login, avatar_url: "" } : null,
});
const comment = (id: number, at: string) => ({ id, created_at: at }) as IssueCommentOnPr;
const review = (id: number, at: string | null, state = "COMMENTED", body = "") =>
  ({ id, submitted_at: at, state, body }) as Review;
const event = (name: string, at: string, id = 1) =>
  ({ event: name, created_at: at, id }) as TimelineEvent;
const thread = (id: number, reviewId: number | null) =>
  ({ root: { id, pull_request_review_id: reviewId, created_at: "2024-01-09" } }) as ReviewThread;

describe("mergeTimeline", () => {
  test("puts every source in order and drops what the endpoints cover", () => {
    const feed = mergeTimeline(
      [
        event("labeled", "2024-01-02"),
        event("commented", "2024-01-03"),
        event("subscribed", "2024-01-03"),
      ],
      [comment(1, "2024-01-03")],
      [review(2, "2024-01-01"), review(3, null, "PENDING")],
      [],
      [thread(9, null)],
    );
    expect(feed.map((item) => item.kind)).toEqual(["review", "event", "comment", "thread"]);
  });

  test("groups consecutive commits and splits them around a comment", () => {
    const feed = mergeTimeline(
      [],
      [comment(1, "2024-01-03")],
      [],
      [commit("a", "2024-01-01"), commit("b", "2024-01-02"), commit("c", "2024-01-04")],
    );
    expect(feed.map((item) => item.kind)).toEqual(["commitGroup", "comment", "event"]);
  });

  test("dates a rebased commit by when it was rebased and names its author", () => {
    const [item] = mergeTimeline([], [], [], [commit("a", "2024-05-01")]);
    expect(item).toMatchObject({ at: "2024-05-01", authorName: "Daniil", actor: undefined });
  });

  test("shows one row for the same event", () => {
    expect(
      mergeTimeline([event("closed", "2024-01-01", 5), event("closed", "2024-01-01", 5)], []),
    ).toHaveLength(1);
  });
});

test("a merge leaves out the close that came with it, not an earlier one", () => {
  const feed = mergeTimeline(
    [
      event("closed", "2024-01-01T00:00:00Z", 1),
      event("merged", "2024-01-03T00:00:00Z", 2),
      event("closed", "2024-01-03T00:00:01Z", 3),
    ],
    [],
  );
  expect(feed.map((item) => item.kind === "event" && item.id)).toEqual([1, 2]);
});

describe("threadsByReview", () => {
  test("keeps threads whose review is missing", () => {
    const { byReview, loose } = threadsByReview(
      [thread(1, 10), thread(2, 10), thread(3, 99), thread(4, null)],
      [review(10, "2024-01-01")],
    );
    expect(byReview.get(10)).toHaveLength(2);
    expect(loose.map((t) => t.root.id)).toEqual([3, 4]);
  });

  test("only comment-only reviews without a thread are reply-only", () => {
    expect(isReplyOnlyReview(review(1, "x"), 0)).toBe(true);
    expect(isReplyOnlyReview(review(1, "x"), 1)).toBe(false);
    expect(isReplyOnlyReview(review(1, "x", "APPROVED"), 0)).toBe(false);
    expect(isReplyOnlyReview(review(1, "x", "COMMENTED", "Nice"), 0)).toBe(false);
  });
});

test("appendQuote keeps what was typed and quotes every line", () => {
  expect(appendQuote("", "one\n\ntwo")).toBe("> one\n>\n> two\n\n");
  expect(appendQuote("Hi\n", "one")).toBe("Hi\n\n> one\n\n");
});
