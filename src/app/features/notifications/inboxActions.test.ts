import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { toast } from "sonner";
import { clearETagCache } from "@/app/lib/github/client";
import { queryClient } from "@/app/lib/query";
import { useAuthStore } from "@/app/stores/auth";
import { clearRateLimit } from "@/app/stores/rateLimit";
import type { Notification, NotificationFeed } from "./api";
import { markDone, runTriage, undoDone } from "./inboxActions";
import {
  markEverythingRead,
  NOTIFICATIONS_KEY,
  refreshNotifications,
  useNotificationState,
} from "./service";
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
    fetchedAt: T + UNDO_WINDOW_MS,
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

test("an overdue Done waits for a fresh feed, and new activity cancels it", async () => {
  github(200, [{ ...item("1"), updated_at: "2026-10-17T10:30:00Z" }, item("2", "c/d")]);
  queryClient.setQueryData<NotificationFeed>(NOTIFICATIONS_KEY, { ...cached(), fetchedAt: T });
  const old = Date.now() - 3_600_000;
  markDone([item("1"), item("2", "c/d")], old);
  await runTriage();
  expect(calls).toEqual([]);
  await refreshNotifications(Number.MAX_SAFE_INTEGER);
  await runTriage();
  expect(calls).toEqual(["GET /notifications", "DELETE /notifications/threads/2"]);
  expect(cached().items.map((row) => row.id)).toEqual(["1"]);
});

test("trying a refused Done again leaves no undo window and lists it as done now", async () => {
  github(403, { message: "Forbidden" });
  const error = spyOn(toast, "error").mockImplementation(() => "id");
  markDone([item("1")], T);
  await runTriage(T + UNDO_WINDOW_MS);
  const { action } = error.mock.calls[0]![1] as unknown as { action: { onClick: () => void } };
  const before = Date.now();
  action.onClick();
  const { at } = useTriageStore.getState().leaving["1"]!;
  expect(at).toBeGreaterThanOrEqual(before - UNDO_WINDOW_MS);
  expect(at).toBeLessThanOrEqual(Date.now() - UNDO_WINDOW_MS);
});

test("mark all read covers threads kept here and their unread marks", async () => {
  github(202, { message: "ok" });
  useTriageStore.setState({
    kept: { "8": { item: item("8"), at: T }, "9": { item: item("9", "c/d"), at: T } },
  });
  useNotificationState.setState({ unread: { "8": T, "9": T } });
  await markEverythingRead("a/b");
  const { kept } = useTriageStore.getState();
  expect([kept["8"]!.item.unread, kept["9"]!.item.unread]).toEqual([false, true]);
  expect(useNotificationState.getState().unread).toEqual({ "9": T });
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
