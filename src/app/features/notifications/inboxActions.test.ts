import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { toast } from "sonner";
import { clearETagCache } from "@/app/lib/github/client";
import { queryClient } from "@/app/lib/query";
import { useAuthStore } from "@/app/stores/auth";
import { clearRateLimit } from "@/app/stores/rateLimit";
import type { Notification, NotificationFeed } from "./api";
import { markDone, runTriage, undoDone } from "./inboxActions";
import { markEverythingRead, NOTIFICATIONS_KEY, useNotificationState } from "./service";
import { UNDO_WINDOW_MS, useTriageStore } from "./triage";

const item = (id: string, repo = "a/b"): Notification => ({
  id,
  unread: true,
  reason: "mention",
  updated_at: "2026-10-17T10:00:00Z",
  last_read_at: null,
  subject: { title: id, type: "Issue", url: null },
  repository: { full_name: repo, html_url: "" },
});
const T = Date.parse("2026-10-17T11:00:00Z");
const cached = () => queryClient.getQueryData<NotificationFeed>(NOTIFICATIONS_KEY)!;
let calls: string[];

function github(status: number, body?: unknown) {
  calls = [];
  spyOn(globalThis, "fetch").mockImplementation((async (
    input: string | URL | Request,
    init?: RequestInit,
  ) => {
    calls.push(`${init?.method ?? "GET"} ${new URL(String(input)).pathname}`);
    return new Response(body ? JSON.stringify(body) : null, {
      status,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch);
}

beforeEach(() => {
  useAuthStore.getState().setToken("triage-test");
  queryClient.setQueryData(NOTIFICATIONS_KEY, {
    items: [item("1"), item("2", "c/d")],
    pages: 1,
    hasMore: false,
    pollInterval: 60_000,
  });
});
afterEach(() => {
  mock.restore();
  queryClient.clear();
  clearETagCache();
  clearRateLimit();
  useAuthStore.getState().clear();
  useNotificationState.setState({ unread: {}, busy: [] });
  useTriageStore.setState({ leaving: {}, done: [], snoozed: {}, kept: {} });
});

test("Done reaches GitHub only after the undo window", async () => {
  github(204);
  markDone([item("1")], T);
  await runTriage(T + UNDO_WINDOW_MS - 1);
  expect(calls).toEqual([]);
  await runTriage(T + UNDO_WINDOW_MS);
  expect(calls).toEqual(["DELETE /notifications/threads/1"]);
  expect(cached().items.map((row) => row.id)).toEqual(["2"]);
  expect(useTriageStore.getState().done.map((row) => row.item.id)).toEqual(["1"]);
});

test("undo in time sends nothing", async () => {
  github(204);
  markDone([item("1")], T);
  undoDone(["1"], T + 1000);
  await runTriage(T + UNDO_WINDOW_MS * 2);
  expect(calls).toEqual([]);
  expect(useTriageStore.getState().done).toEqual([]);
});

test("a refused Done brings the thread back and says so", async () => {
  github(403, { message: "Forbidden" });
  const error = spyOn(toast, "error").mockImplementation(() => "id");
  markDone([item("1")], T);
  await runTriage(T + UNDO_WINDOW_MS);
  expect(useTriageStore.getState().leaving).toEqual({});
  expect(useTriageStore.getState().done).toEqual([]);
  expect(cached().items).toHaveLength(2);
  expect(error).toHaveBeenCalledTimes(1);
});

test("mark all read: one request, for everything or one repository", async () => {
  github(202, { message: "ok" });
  await markEverythingRead("a/b");
  expect(calls).toEqual(["PUT /repos/a/b/notifications"]);
  expect(cached().items.map((row) => row.unread)).toEqual([false, true]);
  await markEverythingRead();
  expect(calls[1]).toBe("PUT /notifications");
  expect(cached().items.some((row) => row.unread)).toBe(false);
});

test("a refused mark-all-read leaves the list unread and throws", async () => {
  github(403, { message: "Forbidden" });
  await expect(markEverythingRead()).rejects.toThrow();
  expect(cached().items.every((row) => row.unread)).toBe(true);
});
