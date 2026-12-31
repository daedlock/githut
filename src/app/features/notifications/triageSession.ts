import { create } from "zustand";
import { type Notification, notificationPageKey, notificationTarget } from "./api";

/**
 * The run of notifications you're working through. Opening a row records the
 * list as it was, so the page can offer "Done and next" and "Next" in the
 * order you saw. In memory only: it means nothing after a reload.
 */
export type TriageEntry = { id: string; href: string; page: string };
type TriageSession = { entries: TriageEntry[]; opened: string[]; inboxHref: string };

const NONE: TriageSession = { entries: [], opened: [], inboxHref: "/" };
export const useTriageSession = create<TriageSession>(() => NONE);

export function triageEntries(rows: Notification[]): TriageEntry[] {
  return rows.flatMap((item) => {
    const { href, internal } = notificationTarget(item);
    return internal ? [{ id: item.id, href, page: notificationPageKey(href) }] : [];
  });
}

export function startTriageSession(rows: Notification[], id: string, inboxHref: string) {
  useTriageSession.setState((state) => ({
    entries: triageEntries(rows),
    // Several tabs opened from one list each keep their bar.
    opened: [...state.opened.filter((other) => other !== id), id].slice(-50),
    inboxHref,
  }));
}

export function markOpened(id: string) {
  useTriageSession.setState((state) => ({
    opened: [...state.opened.filter((other) => other !== id), id].slice(-50),
  }));
}

export function closeTriageBar(id: string) {
  useTriageSession.setState((state) => ({ opened: state.opened.filter((other) => other !== id) }));
}

/** The entry this page was opened for, if it came from the Inbox. */
export function entryForPage(
  { entries, opened }: Pick<TriageSession, "entries" | "opened">,
  href: string,
): TriageEntry | undefined {
  const page = notificationPageKey(href);
  return entries.find((entry) => entry.page === page && opened.includes(entry.id));
}

/** The next or previous entry that is still in the Inbox. */
export function neighbourEntry(
  entries: TriageEntry[],
  id: string,
  remaining: ReadonlySet<string>,
  direction: 1 | -1,
): TriageEntry | undefined {
  const at = entries.findIndex((entry) => entry.id === id);
  if (at < 0) return undefined;
  for (let i = at + direction; i >= 0 && i < entries.length; i += direction)
    if (remaining.has(entries[i]!.id)) return entries[i];
  return undefined;
}
