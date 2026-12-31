import { queryClient } from "@/app/lib/query";
import { openOrJump } from "@/app/lib/tabActions";
import { useAuthStore } from "@/app/stores/auth";
import { alertsActive, arrivals, newestUpdate } from "./alerts";
import { type NotificationFeed, notificationTarget, type Notification as Thread } from "./api";
import { NOTIFICATIONS_KEY } from "./service";

/** Past this, one alert with a count: a stack of them is noise. */
const MAX_ALERTS = 3;

function show(title: string, body: string, tag: string, open: () => void) {
  try {
    // The tag makes several GitHut windows show one alert, not one each.
    const alert = new Notification(title, { body, tag, icon: "/favicon.svg" });
    alert.onclick = () => {
      window.focus();
      open();
      alert.close();
    };
  } catch {
    // Mobile browsers only allow alerts from a service worker.
  }
}

function announce(items: Thread[]) {
  if (items.length > MAX_ALERTS) {
    show(
      `${items.length} new notifications`,
      [...new Set(items.map((item) => item.repository.full_name))].slice(0, 3).join(", "),
      "githut:many",
      () => openOrJump("/"),
    );
    return;
  }
  for (const item of items) {
    const target = notificationTarget(item);
    show(
      item.subject.title,
      item.repository.full_name,
      `githut:${item.id}:${item.updated_at}`,
      () => openOrJump(target.internal ? target.href : "/"),
    );
  }
}

/** Announces what arrives while GitHut isn't the window you're looking at. */
export function startAlerts(): () => void {
  let account: string | null = null;
  let since: string | null = null;
  const check = () => {
    const token = useAuthStore.getState().token;
    const items = queryClient.getQueryData<NotificationFeed>(NOTIFICATIONS_KEY)?.items;
    if (token !== account) {
      account = token;
      since = null;
    }
    if (!items) return;
    const newest = newestUpdate(items);
    // The first load is what was already there, not news.
    const fresh = since === null ? [] : arrivals(items, since);
    if (since === null || newest > since) since = newest;
    if (fresh.length && alertsActive() && !document.hasFocus()) announce(fresh);
  };
  check();
  return queryClient.getQueryCache().subscribe((event) => {
    if (event.type === "updated" && event.query.queryKey[0] === NOTIFICATIONS_KEY[0]) check();
  });
}
