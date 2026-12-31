import { onlineManager } from "@tanstack/react-query";
import { toast } from "sonner";
import { queryClient } from "@/app/lib/query";
import { useAuthStore } from "@/app/stores/auth";
import type { Notification, NotificationFeed } from "./api";
import { NOTIFICATIONS_KEY, runNotificationAction, useNotificationState } from "./service";
import {
  dueLeaving,
  finishLeave,
  leave,
  markKeptRead,
  moveToInbox,
  snooze,
  UNDO_WINDOW_MS,
  undoLeave,
  unsnooze,
  useTriageStore,
  wake,
} from "./triage";

// Inbox actions that involve the local triage store. Plain read, unread and
// unsubscribe go through runNotificationAction.

/** Threads whose Done request is on its way. */
let sending: ReadonlySet<string> = new Set();

const currentFeed = () => queryClient.getQueryData<NotificationFeed>(NOTIFICATIONS_KEY);

/** Takes the threads out of the Inbox now; GitHub hears about it when undo closes. */
export function markDone(items: Notification[], now = Date.now()) {
  useTriageStore.setState((state) => leave(state, items, now));
}

/** Before the undo window closes nothing was sent; after it, the thread comes back here only. */
export function undoDone(ids: string[], now = Date.now()) {
  useTriageStore.setState((state) => {
    const next = moveToInbox(undoLeave(state, ids), ids, now);
    const late = ids.filter((id) => sending.has(id) && state.leaving[id]);
    if (!late.length) return next;
    return {
      ...next,
      kept: {
        ...next.kept,
        ...Object.fromEntries(late.map((id) => [id, { item: state.leaving[id]!.item, at: now }])),
      },
    };
  });
}

export function snoozeThreads(items: Notification[], until: number) {
  useTriageStore.setState((state) => snooze(state, items, until));
}

export function endSnooze(ids: string[], now = Date.now()) {
  useTriageStore.setState((state) => unsnooze(state, ids, currentFeed()?.items ?? [], now));
}

/** Threads moved back from Done aren't in GitHub's feed; keep their state here too. */
export async function setRead(ids: string[]) {
  const result = await runNotificationAction(ids, "read");
  useTriageStore.setState((state) => markKeptRead(state, result.succeeded));
  return result;
}

/** Runs every second: sends Done for threads past undo once a newer feed is in, and ends due snoozes. */
export async function runTriage(now = Date.now()): Promise<void> {
  const { token } = useAuthStore.getState();
  if (!token) return;
  const { items: feed = [], fetchedAt = 0 } = currentFeed() ?? {};
  const woke = wake(useTriageStore.getState(), feed, now);
  if (woke.state !== useTriageStore.getState()) useTriageStore.setState(woke.state);
  if (woke.woken.length)
    useNotificationState.setState((state) => ({
      unread: { ...state.unread, ...Object.fromEntries(woke.woken.map((id) => [id, now])) },
    }));

  const { commit, cancel } = dueLeaving(useTriageStore.getState(), feed, now, fetchedAt);
  if (cancel.length) useTriageStore.setState((state) => undoLeave(state, cancel));
  // Offline or signed out, the threads stay hidden and are sent on reconnect.
  if (sending.size || !commit.length || !onlineManager.isOnline()) return;
  sending = new Set(commit);
  try {
    const result = await runNotificationAction(commit, "done");
    if (useAuthStore.getState().token !== token) return;
    useTriageStore.setState((state) => finishLeave(state, result.succeeded));
    if (result.failed.length) reportFailure(result.failed);
  } catch (error) {
    reportFailure(
      commit.map((id) => ({
        id,
        message: error instanceof Error ? error.message : "GitHub didn't respond",
      })),
    );
  } finally {
    sending = new Set();
  }
}

function reportFailure(failed: Array<{ id: string; message: string }>) {
  const { leaving } = useTriageStore.getState();
  const items = failed.flatMap(({ id }) => (leaving[id] ? [leaving[id].item] : []));
  useTriageStore.setState((state) =>
    undoLeave(
      state,
      failed.map(({ id }) => id),
    ),
  );
  if (!items.length) return;
  toast.error(
    items.length === 1
      ? "Could not mark the notification done"
      : `Could not mark ${items.length} notifications done`,
    {
      description: failed[0]?.message,
      action: { label: "Try again", onClick: () => markDone(items, Date.now() - UNDO_WINDOW_MS) },
    },
  );
}
