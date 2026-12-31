import { useEffect, useRef, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { useCanMutate } from "@/app/lib/connectivity";
import { useWorkspaceView } from "@/app/stores/workspaceView";
import { focusedTab } from "@/app/workspace/model";
import { useWorkspaceStore } from "@/app/workspace/store";
import { visibleTabIds } from "@/app/workspace/view";
import { startAlerts } from "./alertWatcher";
import { notificationHref, notificationPageKey } from "./api";
import { runTriage, setRead } from "./inboxActions";
import { notificationIsUnread, startNotificationPolling, useInboxItems } from "./service";

const subscribeVisibility = (changed: () => void) => {
  document.addEventListener("visibilitychange", changed);
  return () => document.removeEventListener("visibilitychange", changed);
};

/** Marks threads read, and says so when GitHub didn't take it. */
async function readOrReport(ids: string[]) {
  const failed = await setRead(ids).then(
    (result) => result.failed.map((item) => item.id),
    () => ids,
  );
  if (failed.length)
    toast.error("Could not mark this notification read", {
      id: "notification-read",
      action: { label: "Try again", onClick: () => void readOrReport(failed) },
    });
}

/**
 * Viewing a page marks its notifications read on GitHub, including ones that
 * arrive while you are on it. Each thread update is marked once per visit, so
 * a thread you deliberately mark unread stays unread until something new lands.
 */
export function NotificationsSync() {
  const workspace = useWorkspaceStore((state) => state.workspace);
  const tab = focusedTab(workspace);
  const narrow = useWorkspaceView((state) => state.narrow);
  const items = useInboxItems();
  const { canMutate } = useCanMutate();
  const visible = useSyncExternalStore(subscribeVisibility, () => !document.hidden);
  const pageVisible = visible && visibleTabIds(workspace, narrow).has(tab.id);
  const visited = useRef<{ key: string; marked: Set<string> } | null>(null);
  const page = notificationPageKey(tab.href);
  const key = `${tab.id}:${page}`;
  useEffect(startNotificationPolling, []);
  useEffect(startAlerts, []);
  useEffect(() => {
    void runTriage();
    const timer = setInterval(() => void runTriage(), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!pageVisible) {
      visited.current = null;
      return;
    }
    if (visited.current?.key !== key) visited.current = { key, marked: new Set() };
    if (!canMutate || !items) return;
    if (!/^\/[^/]+\/[^/]+\/(pull|issues)\/\d+$/.test(page)) return;
    const { marked } = visited.current;
    const fresh = items.filter((item) => {
      const href = notificationHref(item);
      return (
        href &&
        notificationPageKey(href) === page &&
        notificationIsUnread(item) &&
        !marked.has(`${item.id}@${item.updated_at}`)
      );
    });
    for (const item of fresh) marked.add(`${item.id}@${item.updated_at}`);
    const ids = fresh.map((item) => item.id);
    if (ids.length) void readOrReport(ids);
  }, [pageVisible, canMutate, items, key, page]);
  return null;
}
