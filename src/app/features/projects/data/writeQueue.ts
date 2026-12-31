/**
 * Ordering for optimistic writes. Requests that touch the same thing go out one
 * at a time, a failed one reverts to what GitHub last confirmed, and a refresh
 * of the item list never lands over an edit it was too early to see.
 */
import type { QueryClient } from "@tanstack/react-query";
import { snapshotWriter } from "./persist";
import type { Item } from "./types";

// ─── Order ──────────────────────────────────────────────────────────────────

const queues = new Map<string, Promise<unknown>>();

/** Run after every earlier write with the same key; at once if there are none. */
export function inOrder<T>(key: string, run: () => Promise<T>): Promise<T> {
  const last = queues.get(key);
  const next = last ? last.then(run, run) : run();
  queues.set(key, next);
  const leave = () => {
    if (queues.get(key) === next) queues.delete(key);
  };
  next.then(leave, leave);
  return next;
}

// ─── Rollback ───────────────────────────────────────────────────────────────

interface Slot {
  confirmed: unknown;
  latest: number;
  pending: number;
}
const slots = new Map<string, Slot>();

/**
 * Open a write to one value (an item's field, a view's name). `current` is what
 * the cache shows before the write is applied.
 */
export function openSlot<T>(key: string, current: T) {
  const slot = slots.get(key) ?? { confirmed: current, latest: 0, pending: 0 };
  slots.set(key, slot);
  const n = ++slot.latest;
  slot.pending++;
  const close = () => {
    if (!--slot.pending) slots.delete(key);
  };
  return {
    /** What GitHub holds now, as far as the writes that finished tell. */
    confirmed: () => slot.confirmed as T,
    /** Whether this was the newest write, so its value is the one to show. */
    landed(value: T) {
      slot.confirmed = value;
      close();
      return slot.latest === n;
    },
    /** Whether to put `confirmed` back: not if a newer write is showing. */
    failed() {
      close();
      return slot.latest === n;
    },
  };
}

// ─── Re-reads ───────────────────────────────────────────────────────────────

const versions = new Map<string, { version: number; busy: number }>();
const versionOf = (id: string) => {
  const v = versions.get(id) ?? { version: 0, busy: 0 };
  versions.set(id, v);
  return v;
};

/** Mark an item or issue as being written. Call the result when the request is done. */
export function writing(id: string) {
  const v = versionOf(id);
  v.version++;
  v.busy++;
  return () => {
    v.version++;
    v.busy--;
  };
}

/** Taken before a re-read: later tells whether its answer is still current. */
export function watchWrites(id: string) {
  const v = versionOf(id);
  const { version } = v;
  return () => !v.busy && v.version === version;
}

// ─── Refreshes ──────────────────────────────────────────────────────────────

/** Quiet time after the last write before the item list may be loaded again. */
const SETTLE_MS = 1500;

interface Activity {
  pending: number;
  /** The list has to be loaded again: a refresh was cut off, or a write failed. */
  reload: boolean;
  timer?: ReturnType<typeof setTimeout>;
  waiting: (() => void)[];
}
const activity = new WeakMap<QueryClient, Map<string, Activity>>();
function activityOf(qc: QueryClient, projectId: string) {
  const projects = activity.get(qc) ?? new Map<string, Activity>();
  activity.set(qc, projects);
  const a: Activity = projects.get(projectId) ?? { pending: 0, reload: false, waiting: [] };
  projects.set(projectId, a);
  return a;
}

const itemsKey = (projectId: string) => ["projects", "items", projectId] as const;

function begin(qc: QueryClient, projectId: string) {
  const a = activityOf(qc, projectId);
  a.pending++;
  clearTimeout(a.timer);
  const queryKey = itemsKey(projectId);
  if (qc.isFetching({ queryKey })) {
    a.reload = true;
    // Takes effect at once; what is showing (earlier edits, loaded pages) stays.
    void qc.cancelQueries({ queryKey });
  }
  const save = snapshotWriter([...queryKey, false]);
  return (reload: boolean) => {
    a.reload ||= reload;
    if (--a.pending) return;
    for (const go of a.waiting.splice(0)) go();
    a.timer = setTimeout(() => {
      const data = qc.getQueryData<{ complete: boolean }>([...queryKey, false]);
      if (data?.complete) save(data);
      const refetchType = a.reload ? "active" : "none";
      if (a.reload) void qc.invalidateQueries({ queryKey: ["projects", "members", projectId] });
      a.reload = false;
      void qc.invalidateQueries({ queryKey, refetchType });
    }, SETTLE_MS);
  };
}

/**
 * Run an optimistic write on some projects' items. `work` must patch the cache
 * before its first await. Never await a refresh of the items inside it: the
 * refresh waits for the write. `reload` says whether the list has to be loaded
 * again afterwards; it always is when `work` throws.
 */
export async function track<T>(
  qc: QueryClient,
  projectIds: Iterable<string>,
  work: () => Promise<T>,
  reload: (result: T) => boolean = () => false,
): Promise<T> {
  const ends = [...new Set(projectIds)].map((id) => begin(qc, id));
  let again = true;
  try {
    const result = await work();
    again = reload(result);
    return result;
  } finally {
    for (const end of ends) end(again);
  }
}

/** Resolves once no write to the project's items is in flight. */
export async function writesSettled(qc: QueryClient, projectId: string) {
  const a = activityOf(qc, projectId);
  while (a.pending) await new Promise<void>((resolve) => a.waiting.push(resolve));
}

// ─── Moves between lists ────────────────────────────────────────────────────

/** GitHub's lists show an archive, restore or removal some seconds late. */
const LAG_MS = 15_000;

interface Move {
  projectId: string;
  /** The list the item is in now; null once it left the project. */
  archived: boolean | null;
  item?: Item;
  until: number;
}
const moves = new WeakMap<QueryClient, Map<string, Move>>();
const movesOf = (qc: QueryClient) => {
  const m = moves.get(qc) ?? new Map<string, Move>();
  moves.set(qc, m);
  return m;
};

/** Note which list an item went to, for refreshes GitHub answers too early. */
export function noteMove(
  qc: QueryClient,
  projectId: string,
  id: string,
  archived: boolean | null,
  item?: Item,
) {
  movesOf(qc).set(id, { projectId, archived, item, until: Date.now() + LAG_MS });
}

/** A list as GitHub just answered, with the recent moves it doesn't show yet. */
export function withMoves(
  qc: QueryClient,
  projectId: string,
  archived: boolean,
  items: Item[],
  shown: Item[],
) {
  const recent = movesOf(qc);
  let out = items;
  for (const [id, move] of recent) {
    if (move.until < Date.now()) recent.delete(id);
    else if (move.projectId !== projectId) continue;
    else if (move.archived !== archived) out = out.filter((i) => i.id !== id);
    else if (!out.some((i) => i.id === id)) {
      const item = shown.find((i) => i.id === id) ?? move.item;
      if (item) out = [...out, item];
    }
  }
  return out;
}
