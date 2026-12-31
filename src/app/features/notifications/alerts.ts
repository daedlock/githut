import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { isParticipating, type Notification as Thread } from "./api";

/** Off until asked for: a browser permission prompt nobody wanted is a dead end. */
export const useAlertsStore = create<{ enabled: boolean }>()(
  persist((): { enabled: boolean } => ({ enabled: false }), {
    name: "githut.alerts.v1",
    storage: createJSONStorage(() => localStorage),
  }),
);

export type AlertsSupport = "unsupported" | "default" | "denied" | "granted";

export function alertsPermission(): AlertsSupport {
  return typeof Notification === "undefined" ? "unsupported" : Notification.permission;
}

/** Alerts are wanted and the browser will show them. */
export function alertsActive(): boolean {
  return useAlertsStore.getState().enabled && alertsPermission() === "granted";
}

export async function enableAlerts(): Promise<AlertsSupport> {
  let permission = alertsPermission();
  if (permission === "default") permission = await Notification.requestPermission();
  useAlertsStore.setState({ enabled: permission === "granted" });
  return permission;
}

/** The newest update in a feed: anything later has just arrived. */
export function newestUpdate(items: Thread[]): string {
  return items.reduce((newest, item) => (item.updated_at > newest ? item.updated_at : newest), "");
}

/** Unread threads you take part in that were updated after `since`. */
export function arrivals(items: Thread[], since: string): Thread[] {
  return items.filter((item) => item.unread && item.updated_at > since && isParticipating(item));
}
