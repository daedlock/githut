import { create } from "zustand";
import { persist } from "zustand/middleware";
import { accountStorage, followAccount } from "@/app/stores/accountStorage";
import type { Notification } from "./api";

// ─── Local triage ──────────────────────────────────────────────────────────
//
// GitHub's API can mark a thread Done but can't list Done threads, bring one
// back, or snooze. Those live here, per account, in this browser only:
//
//   leaving   Done was pressed; the DELETE waits out the undo window first.
//   done      what was marked Done here, newest first, for the Done view.
//   snoozed   hidden until a time, or until something new happens.
//   kept      threads the feed no longer lists (moved back from Done, or a
//             snooze that ended), shown in the Inbox until you're done.

export type DoneRecord = { item: Notification; at: number };
export type SnoozeRecord = { item: Notification; until: number };
export type KeptRecord = { item: Notification; at: number };

export type TriageState = {
  leaving: Record<string, DoneRecord>;
  done: DoneRecord[];
  snoozed: Record<string, SnoozeRecord>;
  kept: Record<string, KeptRecord>;
};

export const UNDO_WINDOW_MS = 6000;
export const DONE_LIMIT = 300;
/** Threads moved back by hand don't stay forever if nobody touches them. */
const KEPT_FOR_MS = 30 * 24 * 60 * 60 * 1000;

const EMPTY: TriageState = { leaving: {}, done: [], snoozed: {}, kept: {} };

export const useTriageStore = create<TriageState>()(
  persist((): TriageState => EMPTY, {
    name: "githut.triage",
    // Titles of private threads: never shared between accounts.
    storage: accountStorage<TriageState>(),
    merge: (persisted) => ({ ...EMPTY, ...(persisted as Partial<TriageState> | undefined) }),
  }),
);
followAccount("githut.triage", {
  rehydrate: () => useTriageStore.persist.rehydrate(),
  snapshot: () => useTriageStore.getState(),
  adopt: (pending) => useTriageStore.setState((state) => mergeTriage(state, pending)),
});

function mergeTriage(state: TriageState, pending: TriageState): TriageState {
  return {
    leaving: { ...state.leaving, ...pending.leaving },
    done: addDone(state.done, pending.done),
    snoozed: { ...state.snoozed, ...pending.snoozed },
    kept: { ...state.kept, ...pending.kept },
  };
}

function without<T>(record: Record<string, T>, ids: Iterable<string>): Record<string, T> {
  const next = { ...record };
  for (const id of ids) delete next[id];
  return next;
}

export function addDone(done: DoneRecord[], added: DoneRecord[]): DoneRecord[] {
  const ids = new Set(added.map((record) => record.item.id));
  return [...added, ...done.filter((record) => !ids.has(record.item.id))]
    .sort((a, b) => b.at - a.at)
    .slice(0, DONE_LIMIT);
}

/** New activity since a thread was put away brings it back. */
const isNewer = (item: Notification, record: { item: Notification }) =>
  item.updated_at > record.item.updated_at;

/**
 * The feed with local triage applied, newest first. A snooze that ended sorts
 * by when it ended, so the thread returns to the top instead of to where its
 * last comment left it.
 */
export function inboxItems(
  feed: Notification[],
  { snoozed, leaving, kept }: Pick<TriageState, "snoozed" | "leaving" | "kept">,
): Notification[] {
  const hidden = (item: Notification) => {
    const record = leaving[item.id] ?? snoozed[item.id];
    return !!record && !isNewer(item, record);
  };
  const shown = feed.filter((item) => !hidden(item));
  const keptIds = Object.keys(kept);
  if (!keptIds.length) return shown;
  const inFeed = new Set(feed.map((item) => item.id));
  for (const id of keptIds) {
    const { item } = kept[id]!;
    if (!inFeed.has(id) && !hidden(item)) shown.push(item);
  }
  const sortKey = (item: Notification) =>
    Math.max(Date.parse(item.updated_at), kept[item.id]?.at ?? 0);
  return shown.sort((a, b) => sortKey(b) - sortKey(a));
}

// ─── Transitions ───────────────────────────────────────────────────────────

/** Hide now; `takeDue` hands the threads over once undo is no longer offered. */
export function leave(state: TriageState, items: Notification[], now: number): TriageState {
  return {
    ...state,
    leaving: {
      ...state.leaving,
      ...Object.fromEntries(items.map((item) => [item.id, { item, at: now }])),
    },
  };
}

export function undoLeave(state: TriageState, ids: string[]): TriageState {
  return { ...state, leaving: without(state.leaving, ids) };
}

/**
 * Threads whose undo window has passed. Ones that moved on since are let go,
 * which only a feed fetched after the window can show: until there is one
 * (after a restart, say) the rest wait.
 */
export function dueLeaving(
  state: TriageState,
  feed: Notification[],
  now: number,
  fetchedAt: number,
): { commit: string[]; cancel: string[] } {
  const byId = new Map(feed.map((item) => [item.id, item]));
  const commit: string[] = [];
  const cancel: string[] = [];
  for (const [id, record] of Object.entries(state.leaving)) {
    const current = byId.get(id);
    if (current && isNewer(current, record)) cancel.push(id);
    else if (record.at + UNDO_WINDOW_MS <= Math.min(now, fetchedAt)) commit.push(id);
  }
  return { commit, cancel };
}

/** After GitHub accepted Done: remember it, and forget any snooze. */
export function finishLeave(state: TriageState, ids: string[]): TriageState {
  // Undone while the request was on its way: leave that alone.
  const gone = ids.filter((id) => state.leaving[id]);
  return {
    leaving: without(state.leaving, gone),
    done: addDone(
      state.done,
      gone.map((id) => state.leaving[id]!),
    ),
    snoozed: without(state.snoozed, gone),
    kept: without(state.kept, gone),
  };
}

export function moveToInbox(state: TriageState, ids: string[], now: number): TriageState {
  const set = new Set(ids);
  const back = state.done.filter((record) => set.has(record.item.id));
  return {
    ...state,
    done: state.done.filter((record) => !set.has(record.item.id)),
    kept: {
      ...state.kept,
      ...Object.fromEntries(back.map(({ item }) => [item.id, { item, at: now }])),
    },
  };
}

export function snooze(state: TriageState, items: Notification[], until: number): TriageState {
  return {
    ...state,
    snoozed: {
      ...state.snoozed,
      ...Object.fromEntries(items.map((item) => [item.id, { item, until }])),
    },
  };
}

/** Back where it was. Only a thread the feed lost has to be kept here. */
export function unsnooze(
  state: TriageState,
  ids: string[],
  feed: Notification[],
  now: number,
): TriageState {
  const kept = { ...state.kept };
  const inFeed = new Set(feed.map((item) => item.id));
  for (const id of ids) {
    const record = state.snoozed[id];
    if (record && !inFeed.has(id)) kept[id] = { item: record.item, at: kept[id]?.at ?? now };
  }
  return { ...state, kept, snoozed: without(state.snoozed, ids) };
}

/** Ends snoozes that are due or overtaken by new activity, and drops stale kept rows. */
export function wake(
  state: TriageState,
  feed: Notification[],
  now: number,
): { state: TriageState; woken: string[] } {
  const byId = new Map(feed.map((item) => [item.id, item]));
  const woken: string[] = [];
  const overtaken: string[] = [];
  for (const [id, record] of Object.entries(state.snoozed)) {
    const current = byId.get(id);
    if (current && isNewer(current, record)) overtaken.push(id);
    else if (record.until <= now) woken.push(id);
  }
  const stale = Object.entries(state.kept)
    .filter(([, record]) => record.at + KEPT_FOR_MS <= now)
    .map(([id]) => id);
  if (!woken.length && !overtaken.length && !stale.length) return { state, woken };
  const next = { ...state, kept: without(state.kept, stale) };
  for (const id of woken)
    next.kept[id] = { item: state.snoozed[id]!.item, at: state.snoozed[id]!.until };
  next.snoozed = without(state.snoozed, [...woken, ...overtaken]);
  return { state: next, woken };
}

/** A kept thread isn't in the feed, so its read state is tracked here. */
export function markKeptRead(state: TriageState, ids: string[]): TriageState {
  const hits = ids.filter((id) => state.kept[id]?.item.unread);
  if (!hits.length) return state;
  const kept = { ...state.kept };
  for (const id of hits) kept[id] = { ...kept[id]!, item: { ...kept[id]!.item, unread: false } };
  return { ...state, kept };
}

// ─── Snooze times ──────────────────────────────────────────────────────────

export type SnoozeOption = { id: string; label: string; until: number };

export function snoozeOptions(now: Date): SnoozeOption[] {
  const at = (days: number, hour: number) => {
    const date = new Date(now);
    date.setDate(date.getDate() + days);
    date.setHours(hour, 0, 0, 0);
    return date.getTime();
  };
  const options: SnoozeOption[] = [
    { id: "hour", label: "In an hour", until: now.getTime() + 60 * 60 * 1000 },
  ];
  if (now.getHours() < 16) options.push({ id: "evening", label: "This evening", until: at(0, 18) });
  options.push({ id: "tomorrow", label: "Tomorrow", until: at(1, 9) });
  // Monday is "next week" from any day, a full week away on a Monday.
  options.push({ id: "week", label: "Next week", until: at((8 - now.getDay()) % 7 || 7, 9) });
  return options;
}

export function formatSnoozeTime(until: number, now = Date.now()): string {
  const date = new Date(until);
  const time = date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (date.toDateString() === new Date(now).toDateString()) return time;
  const near = until - now < 6 * 24 * 60 * 60 * 1000;
  const day = date.toLocaleDateString(
    undefined,
    near ? { weekday: "short" } : { month: "short", day: "numeric" },
  );
  return `${day}, ${time}`;
}
