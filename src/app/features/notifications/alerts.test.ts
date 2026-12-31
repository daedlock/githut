import { expect, test } from "bun:test";
import { arrivals, newestUpdate } from "./alerts";
import type { Notification } from "./api";

const thread = (id: string, updated_at: string, extra: Partial<Notification> = {}) =>
  ({ id, updated_at, unread: true, reason: "mention", ...extra }) as Notification;

test("only unread threads you take part in, updated since the last look", () => {
  const seen = [thread("1", "2026-01-01T00:00:00Z"), thread("2", "2026-01-02T00:00:00Z")];
  const since = newestUpdate(seen);
  expect(since).toBe("2026-01-02T00:00:00Z");
  const now = [
    ...seen,
    thread("3", "2026-01-03T00:00:00Z"),
    thread("4", "2026-01-03T00:00:00Z", { unread: false }),
    thread("5", "2026-01-03T00:00:00Z", { reason: "subscribed" }),
    // Loaded by "Load more": older, so not news.
    thread("6", "2025-01-01T00:00:00Z"),
  ];
  expect(arrivals(now, since).map((item) => item.id)).toEqual(["3"]);
});

test("a thread with a new comment counts again", () => {
  const since = newestUpdate([thread("1", "2026-01-01T00:00:00Z")]);
  expect(arrivals([thread("1", "2026-01-01T00:05:00Z")], since)).toHaveLength(1);
});
