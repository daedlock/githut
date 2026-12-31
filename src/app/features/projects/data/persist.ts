/**
 * Per-account IndexedDB snapshots of project queries, so reopening a project
 * paints from cache before the network answers (docs/design/projects.md §13).
 *
 * Scoped to the directory, project meta and item lists. Snapshots are keyed by
 * the verified account, expire after 7 days and are cleared on sign-out.
 */
import type { QueryClient } from "@tanstack/react-query";
import { clear, createStore, del, get, set, type UseStore } from "idb-keyval";
import { useAuthStore } from "@/app/stores/auth";

/** Bump when a cached shape changes: old snapshots are then ignored. */
const VERSION = 3;
const MAX_AGE = 7 * 24 * 60 * 60 * 1000;

let store: UseStore | null = null;
function db() {
  if (typeof indexedDB === "undefined") return null;
  store ??= createStore("githut-projects", "queries");
  return store;
}

const accountKey = (key: readonly unknown[]) => {
  const account = useAuthStore.getState().accountId;
  return account == null ? null : `${VERSION}:${account}:${JSON.stringify(key)}`;
};

interface Snapshot<T> {
  at: number;
  data: T;
}

/**
 * Saves data loaded for the account signed in now. Take it before the request:
 * after a switch the answer belongs to the previous account and is dropped.
 */
export function snapshotWriter(key: readonly unknown[]) {
  const k = accountKey(key);
  return (data: unknown) => {
    const s = db();
    if (!k || !s || accountKey(key) !== k) return;
    void set(k, { at: Date.now(), data } satisfies Snapshot<unknown>, s).catch(() => {});
  };
}

/** Wrap a queryFn so its successful result is written to IDB. */
export function persisted<A, T>(key: readonly unknown[], fn: (arg: A) => Promise<T>) {
  return async (arg: A) => {
    const save = snapshotWriter(key);
    const data = await fn(arg);
    save(data);
    return data;
  };
}

/** Put a snapshot into the cache if the entry is still empty. */
export async function restore(qc: QueryClient, key: readonly unknown[]) {
  if (qc.getQueryData(key) !== undefined) return;
  const k = accountKey(key);
  const s = db();
  if (!k || !s) return;
  try {
    const snap = await get<Snapshot<unknown>>(k, s);
    if (!snap) return;
    if (Date.now() - snap.at > MAX_AGE) {
      void del(k, s);
      return;
    }
    // The network may have answered, or the account changed, while we read.
    if (qc.getQueryData(key) !== undefined || accountKey(key) !== k) return;
    // Mark it stale (updatedAt = snapshot time) so the mounted query refetches.
    qc.setQueryData(key, snap.data, { updatedAt: snap.at });
  } catch {
    // Storage unavailable: the network path still works.
  }
}

export async function clearProjectSnapshots() {
  const s = db();
  if (s) await clear(s).catch(() => {});
}

useAuthStore.subscribe((state, prev) => {
  if (prev.token && !state.token) void clearProjectSnapshots();
});
