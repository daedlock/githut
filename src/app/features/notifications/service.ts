import { isCancelledError, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { assertCanMutate } from "@/app/lib/connectivity";
import { getGitHubClient } from "@/app/lib/github/client";
import { queryClient } from "@/app/lib/query";
import { accountStorage, followAccount } from "@/app/stores/accountStorage";
import { useAuthStore } from "@/app/stores/auth";
import { getRateBackoff } from "@/app/stores/rateLimit";
import { alertsActive } from "./alerts";
import {
  appendPage,
  fetchNotificationPage,
  isParticipating,
  mergeFirstPage,
  type Notification,
  type NotificationFeed,
  nextNotificationPage,
} from "./api";
import { inboxItems, markKeptRead, useTriageStore } from "./triage";

export const NOTIFICATIONS_KEY = ["notifications", "workspace"] as const;
export type NotificationAction = "read" | "unread" | "done" | "unsubscribe";
export type NotificationResult = {
  succeeded: string[];
  failed: Array<{ id: string; message: string }>;
};

/**
 * Overrides contain thread IDs only, and never change GitHub's read state.
 * Each holds when it was set (`true` from before that was recorded).
 */
export type UnreadOverrides = Record<string, number | true>;
type NotificationState = { unread: UnreadOverrides; busy: string[] };
export const useNotificationState = create<NotificationState>()(
  persist((): NotificationState => ({ unread: {}, busy: [] }), {
    name: "githut.notifications",
    // Thread IDs reveal which private threads an account follows.
    storage: accountStorage<Pick<NotificationState, "unread">>(),
    partialize: (state) => ({ unread: state.unread }),
    // An account with nothing saved must not inherit the previous one's overrides.
    merge: (persisted, current) => ({
      ...current,
      unread: (persisted as Partial<NotificationState> | undefined)?.unread ?? {},
    }),
  }),
);
followAccount("githut.notifications", {
  rehydrate: () => useNotificationState.persist.rehydrate(),
  snapshot: () => useNotificationState.getState().unread,
  adopt: (pending) =>
    useNotificationState.setState((state) => ({ unread: { ...state.unread, ...pending } })),
});

export function notificationIsUnread(item: Notification): boolean {
  return item.unread || !!useNotificationState.getState().unread[item.id];
}

/**
 * Device-only unread gives way to github.com: an override ends once the
 * thread is read there after it was set, or once the thread is gone (Done
 * elsewhere) from a feed that is fully loaded.
 */
export function pruneUnreadOverrides(
  unread: UnreadOverrides,
  feed: Pick<NotificationFeed, "items" | "hasMore">,
): UnreadOverrides {
  const byId = new Map(feed.items.map((item) => [item.id, item]));
  let changed = false;
  const next: UnreadOverrides = {};
  for (const [id, at] of Object.entries(unread)) {
    const item = byId.get(id);
    const readAt = item?.last_read_at ? Date.parse(item.last_read_at) : 0;
    const gone = !item && !feed.hasMore;
    if (gone || readAt > (at === true ? 0 : at)) changed = true;
    else next[id] = at;
  }
  return changed ? next : unread;
}

/** A poll asks for page 1 only and keeps any older pages already loaded. */
async function pollFirstPage(signal?: AbortSignal): Promise<NotificationFeed> {
  const fetchedAt = Date.now();
  const first = await fetchNotificationPage(1, signal);
  const feed = {
    ...mergeFirstPage(first, queryClient.getQueryData<NotificationFeed>(NOTIFICATIONS_KEY)),
    fetchedAt,
  };
  const { unread, busy } = useNotificationState.getState();
  if (!busy.length) {
    const pruned = pruneUnreadOverrides(unread, feed);
    if (pruned !== unread) useNotificationState.setState({ unread: pruned });
  }
  return feed;
}

/** Consumers observe the same cache without starting another polling loop. */
export function useNotifications() {
  return useQuery(
    {
      queryKey: NOTIFICATIONS_KEY,
      queryFn: ({ signal }) => pollFirstPage(signal),
      enabled: false,
    },
    queryClient,
  );
}

/** The feed as the Inbox shows it: without what you snoozed or just marked Done. */
export function useInboxItems(): Notification[] | undefined {
  // Not `data`: every poll changes it, even when no thread did.
  const feed = useNotifications().data?.items;
  const snoozed = useTriageStore((state) => state.snoozed);
  const leaving = useTriageStore((state) => state.leaving);
  const kept = useTriageStore((state) => state.kept);
  return useMemo(
    () => feed && inboxItems(feed, { snoozed, leaving, kept }),
    [feed, snoozed, leaving, kept],
  );
}

/** Counts what the Inbox opens on (Participating), so the sidebar and list agree. */
export function useNotificationUnreadCount(
  filter: "participating" | "all" = "participating",
): number {
  const items = useInboxItems();
  const unread = useNotificationState((state) => state.unread);
  return (
    items?.filter(
      (item) => (filter === "all" || isParticipating(item)) && (item.unread || unread[item.id]),
    ).length ?? 0
  );
}

let loadingMore: Promise<void> | undefined;

/** The Inbox's "Load more": one older page, on request, never polled. */
export function loadMoreNotifications(): Promise<void> {
  loadingMore ??= (async () => {
    const feed = queryClient.getQueryData<NotificationFeed>(NOTIFICATIONS_KEY);
    if (!feed?.hasMore) return;
    const token = useAuthStore.getState().token;
    const page = nextNotificationPage(feed);
    const next = await fetchNotificationPage(page);
    if (useAuthStore.getState().token !== token) return;
    queryClient.setQueryData<NotificationFeed>(
      NOTIFICATIONS_KEY,
      (current) => current && appendPage(current, next),
    );
  })().finally(() => {
    loadingMore = undefined;
  });
  return loadingMore;
}

let poll: { token: string; at: number; promise?: Promise<unknown> } | undefined;

/** Shared by the visible-window owner and future notification watchers. */
export async function refreshNotifications(now = Date.now()): Promise<void> {
  const { token, expired } = useAuthStore.getState();
  if (useNotificationState.getState().busy.length) return;
  if (
    !token ||
    expired ||
    // Same signal TanStack Query uses to pause polling in a hidden window.
    // Browser alerts are for exactly that window, so they keep it going.
    (!alertsActive() &&
      typeof document !== "undefined" &&
      (document.hidden || document.visibilityState === "hidden")) ||
    (typeof navigator !== "undefined" && navigator.onLine === false)
  )
    return;
  const existing = queryClient.getQueryState<NotificationFeed>(NOTIFICATIONS_KEY);
  if (poll?.token !== token || !existing) poll = undefined;
  if (poll?.promise) {
    await poll.promise;
    return;
  }
  const interval = (existing?.data?.pollInterval ?? 60_000) * getRateBackoff("core", now);
  const last = poll?.at ?? existing?.dataUpdatedAt ?? 0;
  if (last && now - last < interval) return;
  const attempt = { token, at: now, promise: undefined as Promise<unknown> | undefined };
  poll = attempt;
  attempt.promise = queryClient.fetchQuery({
    queryKey: NOTIFICATIONS_KEY,
    queryFn: ({ signal }) => pollFirstPage(signal),
    staleTime: 0,
    retry: false,
  });
  try {
    await attempt.promise;
  } catch (error) {
    if (isCancelledError(error) && poll === attempt) poll = undefined;
    throw error;
  } finally {
    attempt.promise = undefined;
  }
}

/** Mount exactly once for a workspace, outside the individual tab providers. */
export function startNotificationPolling(): () => void {
  const refresh = () => {
    void refreshNotifications().catch(() => {});
  };
  refresh();
  const timer = setInterval(refresh, 1000);
  document.addEventListener("visibilitychange", refresh);
  window.addEventListener("online", refresh);
  const stopAuth = useAuthStore.subscribe(refresh);
  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", refresh);
    window.removeEventListener("online", refresh);
    stopAuth();
  };
}

/**
 * GitHub's own "mark all as read", for every notification up to now or for
 * one repository. It answers before the work is finished, so the loaded rows
 * are updated here instead of being fetched again too early.
 */
export async function markEverythingRead(repo?: string): Promise<void> {
  assertCanMutate();
  const token = useAuthStore.getState().token;
  const at = new Date().toISOString();
  await queryClient.cancelQueries({ queryKey: NOTIFICATIONS_KEY });
  await getGitHubClient().request(
    repo ? `PUT /repos/${repo}/notifications` : "PUT /notifications",
    {
      last_read_at: at,
      ...(repo ? {} : { read: true }),
    },
  );
  if (useAuthStore.getState().token !== token) return;
  const covers = (item: Notification) =>
    item.updated_at <= at &&
    (!repo || item.repository.full_name.toLowerCase() === repo.toLowerCase());
  const feed = queryClient.getQueryData<NotificationFeed>(NOTIFICATIONS_KEY);
  // Threads moved back to the Inbox here aren't in the feed.
  const kept = Object.values(useTriageStore.getState().kept).map((record) => record.item);
  const covered = new Set([...(feed?.items ?? []), ...kept].filter(covers).map((item) => item.id));
  queryClient.setQueryData<NotificationFeed>(
    NOTIFICATIONS_KEY,
    (current) =>
      current && {
        ...current,
        items: current.items.map((item) => (covers(item) ? { ...item, unread: false } : item)),
      },
  );
  useTriageStore.setState((state) => markKeptRead(state, [...covered]));
  useNotificationState.setState((state) => ({
    unread: Object.fromEntries(Object.entries(state.unread).filter(([id]) => !covered.has(id))),
  }));
}

/** Optimistic per-thread updates, with rollback limited to the failed IDs. */
export async function runNotificationAction(
  ids: string[],
  action: NotificationAction,
): Promise<NotificationResult> {
  if (action !== "unread") assertCanMutate();
  const token = useAuthStore.getState().token;
  await queryClient.cancelQueries({ queryKey: NOTIFICATIONS_KEY });
  if (useAuthStore.getState().token !== token)
    throw new Error("Session changed. Try again in the current account.");
  const before = queryClient.getQueryData<NotificationFeed>(NOTIFICATIONS_KEY);
  const previousUnread = useNotificationState.getState().unread;
  const busy = new Set(useNotificationState.getState().busy);
  const targets = [...new Set(ids)].filter((id) => !busy.has(id));
  const result: NotificationResult = { succeeded: [], failed: [] };
  if (!targets.length) return result;
  useNotificationState.setState((state) => {
    const unread = { ...state.unread };
    for (const id of targets) {
      if (action === "unread") unread[id] = Date.now();
      else if (action !== "unsubscribe") delete unread[id];
    }
    return { unread, busy: [...state.busy, ...targets] };
  });
  const targetSet = new Set(targets);
  if (action === "read" || action === "done")
    queryClient.setQueryData<NotificationFeed>(
      NOTIFICATIONS_KEY,
      (current) =>
        current && {
          ...current,
          ...(action === "done" ? { removed: (current.removed ?? 0) + targets.length } : {}),
          items:
            action === "done"
              ? current.items.filter((item) => !targetSet.has(item.id))
              : current.items.map((item) =>
                  targetSet.has(item.id) ? { ...item, unread: false } : item,
                ),
        },
    );
  let cursor = 0;
  const worker = async () => {
    while (cursor < targets.length) {
      const id = targets[cursor++]!;
      try {
        if (useAuthStore.getState().token !== token)
          throw new Error("Session changed. Try again in the current account.");
        if (action !== "unread") {
          const client = getGitHubClient();
          const path = `/notifications/threads/${encodeURIComponent(id)}`;
          if (action === "read") await client.request(`PATCH ${path}`);
          else if (action === "done") await client.request(`DELETE ${path}`);
          // GitHub's Unsubscribe: quiet until you're mentioned or comment again.
          // (`ignored: true` would block those too.)
          else await client.request(`DELETE ${path}/subscription`);
        }
        result.succeeded.push(id);
      } catch (error) {
        result.failed.push({
          id,
          message: error instanceof Error ? error.message : "Could not update notification",
        });
        if (useAuthStore.getState().token !== token) continue;
        const original = before?.items.find((item) => item.id === id);
        if (original && (action === "done" || action === "read"))
          queryClient.setQueryData<NotificationFeed>(NOTIFICATIONS_KEY, (current) => {
            if (!current) return current;
            const items = current.items.filter((item) => item.id !== id);
            const index = before?.items.findIndex((item) => item.id === id) ?? items.length;
            items.splice(Math.min(index, items.length), 0, original);
            return { ...current, items };
          });
        const was = previousUnread[id];
        if (was)
          useNotificationState.setState((state) => ({ unread: { ...state.unread, [id]: was } }));
      } finally {
        useNotificationState.setState((state) => ({
          busy: state.busy.filter((item) => item !== id),
        }));
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, targets.length) }, worker));
  return result;
}
