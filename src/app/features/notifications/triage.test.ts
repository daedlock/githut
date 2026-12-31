import { expect, test } from "bun:test";
import type { Notification } from "./api";
import {
  addDone,
  DONE_LIMIT,
  dueLeaving,
  finishLeave,
  formatSnoozeTime,
  inboxItems,
  leave,
  markKeptRead,
  moveToInbox,
  snooze,
  snoozeOptions,
  type TriageState,
  UNDO_WINDOW_MS,
  undoLeave,
  unsnooze,
  wake,
} from "./triage";

const T = Date.parse("2026-10-17T10:00:00Z");
const LATER = T + 3_600_000;
const thread = (id: string, updated = "2026-10-17T09:00:00Z", unread = true): Notification => ({
  id,
  unread,
  reason: "mention",
  updated_at: updated,
  last_read_at: null,
  subject: { title: id, type: "Issue", url: null },
  repository: { full_name: "a/b", html_url: "" },
});
const empty: TriageState = { leaving: {}, done: [], snoozed: {}, kept: {} };
const ids = (items: Notification[]) => items.map((item) => item.id);

test("done hides at once, waits out undo, then lands in the Done list", () => {
  const feed = [thread("1"), thread("2")];
  let state = leave(empty, [feed[0]!], T);
  expect(ids(inboxItems(feed, state))).toEqual(["2"]);
  expect(dueLeaving(state, feed, T + UNDO_WINDOW_MS - 1, LATER).commit).toEqual([]);
  expect(ids(inboxItems(feed, undoLeave(state, ["1"])))).toEqual(["1", "2"]);
  expect(dueLeaving(state, feed, T + UNDO_WINDOW_MS, LATER).commit).toEqual(["1"]);
  state = finishLeave(state, ["1"]);
  expect(state.leaving).toEqual({});
  expect(ids(state.done.map((record) => record.item))).toEqual(["1"]);
});

test("a thread undone while its request was in flight is not put back in Done", () => {
  const state = { ...empty, kept: { "1": { item: thread("1"), at: T } } };
  expect(finishLeave(state, ["1"])).toEqual(state);
});

test("new activity during the undo window cancels Done", () => {
  const state = leave(empty, [thread("1")], T);
  const feed = [thread("1", "2026-10-17T10:00:01Z")];
  expect(ids(inboxItems(feed, state))).toEqual(["1"]);
  expect(dueLeaving(state, feed, T + UNDO_WINDOW_MS, LATER)).toEqual({ commit: [], cancel: ["1"] });
});

test("moving back from Done shows the thread even though the feed dropped it", () => {
  const done = finishLeave(leave(empty, [thread("1")], T), ["1"]);
  const back = moveToInbox(done, ["1"], T + 60_000);
  expect(back.done).toEqual([]);
  expect(ids(inboxItems([thread("2", "2026-10-17T09:30:00Z")], back))).toEqual(["1", "2"]);
});

test("the Done list is capped and holds each thread once", () => {
  const many = Array.from({ length: DONE_LIMIT + 5 }, (_, i) => ({
    item: thread(String(i)),
    at: T + i,
  }));
  const done = addDone([], many);
  expect(done).toHaveLength(DONE_LIMIT);
  expect(done[0]!.item.id).toBe(String(DONE_LIMIT + 4));
  expect(addDone(done, [{ item: thread("10"), at: T + 9999 }])).toHaveLength(DONE_LIMIT);
});

test("a snooze hides until due, then returns to the top and is reported as woken", () => {
  const feed = [thread("new", "2026-10-17T10:30:00Z"), thread("1")];
  const state = snooze(empty, [feed[1]!], T + 3_600_000);
  expect(ids(inboxItems(feed, state))).toEqual(["new"]);
  expect(wake(state, feed, T).state).toBe(state);
  const woke = wake(state, feed, T + 3_600_000);
  expect(woke.woken).toEqual(["1"]);
  expect(woke.state.snoozed).toEqual({});
  expect(ids(inboxItems(feed, woke.state))).toEqual(["1", "new"]);
});

test("new activity ends a snooze early without marking it woken", () => {
  const state = snooze(empty, [thread("1")], T + 3_600_000);
  const feed = [thread("1", "2026-10-17T10:00:00Z")];
  expect(ids(inboxItems(feed, state))).toEqual(["1"]);
  const woke = wake(state, feed, T);
  expect(woke.woken).toEqual([]);
  expect(woke.state.snoozed).toEqual({});
});

test("ending a snooze by hand keeps the thread visible if the feed lost it", () => {
  const state = unsnooze(snooze(empty, [thread("1")], T + 1), ["1"], [], T);
  expect(ids(inboxItems([], state))).toEqual(["1"]);
  expect(inboxItems([], markKeptRead(state, ["1"]))[0]!.unread).toBe(false);
  expect(wake(state, [], T + 31 * 86_400_000).state.kept).toEqual({});
});

test("ending a snooze keeps no copy of a thread the feed still lists", () => {
  const feed = [thread("new", "2026-10-17T09:30:00Z"), thread("1")];
  const state = unsnooze(snooze(empty, [feed[1]!], T + 1), ["1"], feed, T);
  expect(state).toEqual(empty);
  expect(ids(inboxItems(feed, state))).toEqual(["new", "1"]);
});

test("Done waits for a feed fetched after the undo window", () => {
  const state = leave(empty, [thread("1")], T);
  const due = T + UNDO_WINDOW_MS;
  expect(dueLeaving(state, [], due * 2, 0).commit).toEqual([]);
  expect(dueLeaving(state, [], due * 2, due - 1).commit).toEqual([]);
  expect(dueLeaving(state, [], due * 2, due).commit).toEqual(["1"]);
});

test("snooze times: evening only while it's ahead, next week is Monday morning", () => {
  const saturday = new Date(2026, 9, 17, 10, 0);
  const options = snoozeOptions(saturday);
  expect(options.map((option) => option.id)).toEqual(["hour", "evening", "tomorrow", "week"]);
  expect(new Date(options[3]!.until)).toEqual(new Date(2026, 9, 19, 9, 0));
  const monday = snoozeOptions(new Date(2026, 9, 19, 17, 0));
  expect(monday.map((option) => option.id)).toEqual(["hour", "tomorrow", "week"]);
  expect(new Date(monday[2]!.until)).toEqual(new Date(2026, 9, 26, 9, 0));
  expect(formatSnoozeTime(saturday.getTime() + 60_000, saturday.getTime())).not.toContain(",");
});
