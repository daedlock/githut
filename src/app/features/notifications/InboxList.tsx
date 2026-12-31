import { useRouter } from "@tanstack/react-router";
import {
  AlarmClock,
  BellOff,
  Check,
  ExternalLink,
  Mail,
  MailOpen,
  MoreHorizontal,
  PanelRight,
  SquarePlus,
} from "lucide-react";
import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { LiveUpdates } from "@/app/components/LiveUpdates";
import { ErrorState } from "@/app/components/PageState";
import { Button } from "@/app/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import {
  BarAction,
  type BarNotice,
  FloatingActionBar,
} from "@/app/features/repo/components/BulkActionBar";
import {
  BulkRowCheckbox,
  SelectionRoot,
  useBulkRow,
  useSelection,
} from "@/app/features/repo/components/BulkSelection";
import { useKeybindings } from "@/app/hooks/useKeybindings";
import { useListNavigation } from "@/app/hooks/useListNavigation";
import { useStableList } from "@/app/hooks/useStableList";
import { cn } from "@/app/lib/cn";
import { useBrowserOnline, useCanMutate } from "@/app/lib/connectivity";
import { describeError } from "@/app/lib/github/errors";
import { openInNewTab, openToSide } from "@/app/lib/tabActions";
import { useTabScope } from "@/app/lib/tabScope";
import { useAuthStore } from "@/app/stores/auth";
import { getRateBackoff } from "@/app/stores/rateLimit";
import { findTab, focusedTab } from "@/app/workspace/model";
import { getWorkspace, useWorkspaceStore } from "@/app/workspace/store";
import {
  isParticipating,
  type Notification,
  notificationGitHubHref,
  notificationHref,
  notificationTarget,
} from "./api";
import { BlockedState, CaughtUp, NoMatches } from "./InboxStates";
import { endSnooze, markDone, setRead, snoozeThreads, undoDone } from "./inboxActions";
import { SnoozeMenu, SnoozeSubmenu } from "./SnoozeMenu";
import {
  loadMoreNotifications,
  type NotificationAction,
  notificationIsUnread,
  refreshNotifications,
  runNotificationAction,
  useInboxItems,
  useNotificationState,
  useNotifications,
} from "./service";
import { ThreadRow } from "./ThreadRow";
import { formatSnoozeTime } from "./triage";
import { startTriageSession } from "./triageSession";

const VERBS: Record<NotificationAction, string> = {
  done: "Done",
  read: "Marked read",
  unread: "Marked unread on this device",
  unsubscribe: "Unsubscribed",
};

const plural = (count: number) => (count > 1 ? ` · ${count} notifications` : "");

/** Selection keys are numbers; GitHub thread IDs are numeric strings. */
const rowKey = (id: string) => Number(id);

/** Older pages the Inbox loads by itself: 1,000 threads, then it asks. */
const AUTO_PAGES = 20;
/** Rows rendered at first and added each time you near the end. */
const ROW_STEP = 60;

export type RowActions = {
  run: (targets: string[], action: NotificationAction) => void;
  snooze: (targets: string[], until: number) => void;
};

/**
 * Fetches the rest of the Inbox a page at a time, so counts, filters and
 * search cover all of it. Stops when GitHub asks for a slower pace, and after
 * an error until you try again.
 */
function useOlderPages(enabled: boolean) {
  const { data } = useNotifications();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      await loadMoreNotifications();
    } catch (cause) {
      setError(cause);
    } finally {
      setLoading(false);
    }
  }, []);
  const wanted =
    enabled && !!data?.hasMore && data.pages < AUTO_PAGES && !error && getRateBackoff("core") <= 1;
  useEffect(() => {
    if (wanted && !loading) void load();
  }, [wanted, loading, load]);
  return { loading: loading || wanted, error, load };
}

/** Grows the rendered rows as the end of the list comes near. */
function useRowWindow(resetKey: string) {
  const [state, setState] = useState({ key: resetKey, limit: ROW_STEP });
  if (state.key !== resetKey) setState({ key: resetKey, limit: ROW_STEP });
  const end = useCallback((node: HTMLElement | null) => {
    if (!node) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting)
          setState((current) => ({ ...current, limit: current.limit + ROW_STEP }));
      },
      { rootMargin: "800px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return { limit: state.key === resetKey ? state.limit : ROW_STEP, end };
}

export function InboxList({
  participating,
  matches,
  filterKey,
  onClearFilters,
  onShowAll,
}: {
  participating: boolean;
  matches: (item: Notification) => boolean;
  /** Changes with the filters, so the stable list starts over; empty without any. */
  filterKey: string;
  onClearFilters: () => void;
  onShowAll: () => void;
}) {
  const { data, isPending, isError, error, isFetching } = useNotifications();
  const items = useInboxItems();
  const online = useBrowserOnline();
  const expired = useAuthStore((state) => state.expired);
  const [actionVersion, setActionVersion] = useState(0);
  const [notice, setNotice] = useState<BarNotice | null>(null);
  const older = useOlderPages(online && !expired);
  const incoming = useMemo(
    () => items?.filter((item) => (!participating || isParticipating(item)) && matches(item)) ?? [],
    [items, participating, matches],
  );
  const { items: all, listProps } = useStableList(incoming, {
    key: (item) => item.id,
    resetKey: `${participating}:${filterKey}:${actionVersion}`,
  });
  const { limit, end } = useRowWindow(`${participating}:${filterKey}`);
  const rows = useMemo(() => all.slice(0, limit), [all, limit]);
  const hiddenUnread = participating
    ? (items?.filter(
        (item) => !isParticipating(item) && matches(item) && notificationIsUnread(item),
      ).length ?? 0)
    : 0;
  useListNavigation(!isPending);

  const dismiss = useCallback(() => setNotice(null), []);
  const succeed = useCallback((message: string, undo?: () => void) => {
    const id = Date.now();
    setNotice({
      id,
      tone: "success",
      message,
      action: undo && {
        label: "Undo",
        run: () => {
          undo();
          setNotice(null);
          setActionVersion((version) => version + 1);
        },
      },
    });
    setActionVersion((version) => version + 1);
  }, []);

  const act = useCallback(
    async (targets: string[], action: NotificationAction, quiet = false) => {
      if (!targets.length) return;
      setNotice(null);
      if (action === "done") {
        const set = new Set(targets);
        const threads = itemsRef.current?.filter((item) => set.has(item.id)) ?? [];
        markDone(threads);
        const ids = threads.map((item) => item.id);
        succeed(`Done${plural(ids.length)}`, () => undoDone(ids));
        return;
      }
      const retry = (failed: string[]) => ({
        label: "Retry",
        run: () => void act(failed, action),
        needsWrite: action !== "unread",
      });
      try {
        const result = await (action === "read"
          ? setRead(targets)
          : runNotificationAction(targets, action));
        const failed = result.failed.map((item) => item.id);
        if (failed.length) {
          setActionVersion((version) => version + 1);
          setNotice({
            id: Date.now(),
            tone: "error",
            message: `Could not update ${failed.length} notification${failed.length === 1 ? "" : "s"}`,
            detail: result.failed[0]?.message,
            action: retry(failed),
          });
        } else if (!quiet) succeed(`${VERBS[action]}${plural(result.succeeded.length)}`);
      } catch (cause) {
        setNotice({
          id: Date.now(),
          tone: "error",
          message: "Could not update notifications",
          detail: describeError(cause),
          action: retry(targets),
        });
      }
    },
    [succeed],
  );
  // Read at the time of the action: `act` keeps its identity across polls.
  const itemsRef = useRef(items);
  useLayoutEffect(() => {
    itemsRef.current = items;
  });

  const actions = useMemo<RowActions>(
    () => ({
      run: (targets, action) => void act(targets, action),
      snooze: (targets, until) => {
        const set = new Set(targets);
        const threads = itemsRef.current?.filter((item) => set.has(item.id)) ?? [];
        if (!threads.length) return;
        snoozeThreads(threads, until);
        const ids = threads.map((item) => item.id);
        succeed(`Snoozed until ${formatSnoozeTime(until)}${plural(ids.length)}`, () =>
          endSnooze(ids),
        );
      },
    }),
    [act, succeed],
  );

  const router = useRouter();
  const onOpen = useCallback(
    (item: Notification, shown: Notification[]) => {
      startTriageSession(shown, item.id, router.state.location.href);
      // Issues and pull requests are marked read by their page. Nothing else
      // does it for the rest, so opening them counts.
      if (!notificationHref(item) && notificationIsUnread(item) && online && !expired)
        void act([item.id], "read", true);
    },
    [router, act, online, expired],
  );

  // Polling never starts offline or with an expired sign-in, so say so
  // instead of showing a skeleton that never resolves.
  const blocked = !data && (!online || expired);
  const complete = !data?.hasMore;

  return (
    <SelectionRoot
      visible={rows.map((item) => rowKey(item.id))}
      bar={<InboxBar notice={notice} onDismiss={dismiss} actions={actions} items={items} />}
    >
      {isError && !blocked && data && (
        <p role="status" className="mb-4 text-caption text-destructive">
          Notifications could not refresh. {describeError(error)}{" "}
          {isFetching ? "Retrying…" : "We'll retry when GitHub is available."}
        </p>
      )}
      {blocked ? (
        <BlockedState offline={!online} />
      ) : isError && !data ? (
        <ErrorState
          title="Could not load notifications"
          error={error}
          onRetry={() => void refreshNotifications(Number.MAX_SAFE_INTEGER).catch(() => {})}
        />
      ) : isPending ? (
        <InboxSkeleton />
      ) : !rows.length && filterKey && (complete || !older.loading) ? (
        <NoMatches
          hasMore={!complete}
          hiddenUnread={hiddenUnread}
          onClear={onClearFilters}
          onShowAll={onShowAll}
        />
      ) : !rows.length && complete ? (
        <CaughtUp hiddenUnread={hiddenUnread} onShowAll={onShowAll} />
      ) : (
        <LiveUpdates ready={!isPending} announce={false}>
          <InboxRows rows={rows} listProps={listProps} actions={actions} onOpen={onOpen} />
        </LiveUpdates>
      )}
      {all.length > rows.length && <div key={limit} ref={end} aria-hidden className="h-px" />}
      {data?.hasMore && !blocked && (
        <div className="mt-3 flex flex-wrap items-center gap-2 px-2">
          <Button
            variant="ghost"
            size="sm"
            disabled={older.loading || !online || expired}
            onClick={() => void older.load()}
          >
            {older.loading ? "Loading older notifications…" : "Load older notifications"}
          </Button>
          {!!older.error && (
            <span role="status" className="text-caption text-destructive">
              {describeError(older.error)}
            </span>
          )}
        </div>
      )}
    </SelectionRoot>
  );
}

export function InboxSkeleton() {
  return (
    <SkeletonGroup label="Loading notifications" className="flex flex-col gap-1">
      {["w-3/5", "w-2/5", "w-1/2", "w-7/12", "w-1/3", "w-5/12"].map((width) => (
        <div key={width} className="flex gap-3 py-2.5 pr-4 pl-10">
          <Skeleton className="mt-0.5 size-4 rounded-full" />
          <div className="flex flex-1 flex-col gap-2 py-0.5">
            <Skeleton className={cn("h-4", width)} />
            <Skeleton className="h-3 w-40" />
          </div>
          <Skeleton className="mt-1 hidden h-3 w-44 @3xl/pane:block" />
        </div>
      ))}
    </SkeletonGroup>
  );
}

const notificationRows = (root: HTMLElement | null) =>
  Array.from(root?.querySelectorAll<HTMLElement>("[data-notification-row]") ?? []);

function focusedNotificationRow(root: HTMLElement | null) {
  const row = document.activeElement?.closest<HTMLElement>("[data-notification-row]");
  return row && root?.contains(row) ? row : null;
}

/** Done removes the focused row; keep triage going from the same slot
 * instead of dropping focus to <body> (and the next `e` doing nothing). */
function useRefocus(root: RefObject<HTMLElement | null>, rows: Notification[]) {
  const slot = useRef<number | null>(null);
  useEffect(() => {
    const index = slot.current;
    if (index == null || !rows.length) return;
    if (focusedNotificationRow(root.current)) return;
    slot.current = null;
    const elements = notificationRows(root.current);
    elements[Math.min(index, elements.length - 1)]
      ?.querySelector<HTMLElement>("[data-keyboard-list-item]")
      ?.focus();
  }, [root, rows]);
  return slot;
}

function InboxRows({
  rows,
  listProps,
  actions,
  onOpen,
}: {
  rows: Notification[];
  listProps: ReturnType<typeof useStableList<Notification>>["listProps"];
  actions: RowActions;
  onOpen: (item: Notification, shown: Notification[]) => void;
}) {
  const localUnread = useNotificationState((state) => state.unread);
  const busy = useNotificationState((state) => state.busy);
  const { canMutate, reason } = useCanMutate();
  const { selected } = useSelection();
  const root = useRef<HTMLElement>(null);
  const refocus = useRefocus(root, rows);

  const keyboardAct = (action: NotificationAction | "toggle") => {
    // A dialog over the page (Settings) owns the keyboard.
    if (document.activeElement?.closest("[role=dialog], [role=alertdialog]")) return;
    const row = focusedNotificationRow(root.current);
    const targets = selected.size
      ? [...selected].map(String)
      : row
        ? [row.dataset.notificationRow!]
        : [];
    if (!targets.length) return;
    if (row) refocus.current = notificationRows(root.current).indexOf(row);
    const next =
      action === "toggle"
        ? rows.some((item) => targets.includes(item.id) && notificationIsUnread(item))
          ? "read"
          : "unread"
        : action;
    if (next !== "unread" && !canMutate) return;
    actions.run(targets, next);
  };

  useKeybindings({
    e: () => keyboardAct("done"),
    u: () => keyboardAct("toggle"),
  });

  return (
    <section ref={root} aria-label="Notifications" className="flex flex-col gap-1" {...listProps}>
      {rows.map((item) => (
        <NotificationRow
          key={item.id}
          item={item}
          unread={item.unread || !!localUnread[item.id]}
          deviceOnly={!!localUnread[item.id] && !item.unread}
          busy={busy.includes(item.id)}
          canMutate={canMutate}
          unavailableReason={reason}
          actions={actions}
          onOpen={() => onOpen(item, rows)}
        />
      ))}
    </section>
  );
}

function InboxBar({
  notice,
  onDismiss,
  actions,
  items,
}: {
  notice: BarNotice | null;
  onDismiss: () => void;
  actions: RowActions;
  items?: Notification[];
}) {
  const { selected } = useSelection();
  const busy = useNotificationState((state) => state.busy);
  const { canMutate, reason } = useCanMutate();
  const { tabId } = useTabScope();
  const isFocused = useWorkspaceStore((state) => focusedTab(state.workspace).id === tabId);
  const ids = [...selected].map(String);
  const anyUnread = !!items?.some((item) => ids.includes(item.id) && notificationIsUnread(item));
  const pending = busy.length > 0;
  const blocked = !canMutate || pending;
  // The bar is fixed to the window; only the focused tab's Inbox shows it.
  if (!isFocused) return null;
  return (
    <FloatingActionBar
      label="Notification bulk actions"
      pending={pending}
      notice={notice}
      onDismiss={onDismiss}
    >
      <BarAction
        icon={Check}
        label="Done"
        hint={reason ?? "Done"}
        shortcut="E"
        disabled={blocked}
        onClick={() => actions.run(ids, "done")}
      />
      {anyUnread ? (
        <BarAction
          icon={MailOpen}
          label="Read"
          hint={reason ?? "Mark read"}
          shortcut="U"
          disabled={blocked}
          onClick={() => actions.run(ids, "read")}
        />
      ) : (
        <BarAction
          icon={Mail}
          label="Unread"
          hint="Mark unread on this device"
          shortcut="U"
          disabled={pending}
          onClick={() => actions.run(ids, "unread")}
        />
      )}
      <SnoozeMenu onSnooze={(until) => actions.snooze(ids, until)}>
        <Button
          variant="ghost"
          size="sm"
          aria-label="Snooze"
          title="Snooze"
          className="max-sm:w-8 max-sm:px-0"
        >
          <AlarmClock data-icon="inline-start" />
          <span className="max-sm:sr-only">Snooze</span>
        </Button>
      </SnoozeMenu>
      <BarAction
        icon={BellOff}
        label="Unsubscribe"
        hint={reason ?? "Unsubscribe until you're mentioned or comment"}
        disabled={blocked}
        onClick={() => actions.run(ids, "unsubscribe")}
      />
    </FloatingActionBar>
  );
}

function NotificationRow({
  item,
  unread,
  deviceOnly,
  busy,
  canMutate,
  unavailableReason,
  actions,
  onOpen,
}: {
  item: Notification;
  unread: boolean;
  deviceOnly: boolean;
  busy: boolean;
  canMutate: boolean;
  unavailableReason?: string;
  actions: RowActions;
  onOpen: () => void;
}) {
  const bulk = useBulkRow(rowKey(item.id));
  const selecting = useSelection().selected.size > 0;
  const { title } = item.subject;
  const ids = [item.id];
  return (
    <div
      data-notification-row={item.id}
      data-live-item={item.id}
      {...bulk?.rowProps}
      className={cn(bulk?.className, "pl-10")}
    >
      {unread && (
        <span
          role="img"
          aria-label={deviceOnly ? "Unread on this device" : "Unread"}
          className={cn(
            "absolute top-[1.1rem] left-[1.15rem] size-1.5 rounded-full bg-primary transition-opacity",
            "group-hover/bulk:opacity-0 group-focus-within/bulk:opacity-0",
            // Touch shows the checkbox at rest, so the dot moves beside it.
            "[@media(hover:none)]:left-1",
            selecting && "opacity-0",
          )}
        />
      )}
      <BulkRowCheckbox number={rowKey(item.id)} label={`Select ${title}`} />
      <ThreadRow
        item={item}
        unread={unread}
        note={deviceOnly && <span>Unread on this device</span>}
        onOpen={onOpen}
        actions={
          <>
            <Button
              variant="ghost"
              size="icon-sm"
              className="[@media(hover:none)]:hidden"
              aria-label={`Done: ${title}`}
              aria-keyshortcuts="e"
              title={unavailableReason ?? "Done (E)"}
              disabled={!canMutate || busy}
              onClick={() => actions.run(ids, "done")}
            >
              <Check />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              className="[@media(hover:none)]:hidden"
              aria-label={`${unread ? "Mark read" : "Mark unread"}: ${title}`}
              aria-keyshortcuts="u"
              title={unread ? (unavailableReason ?? "Mark read (U)") : "Mark unread here (U)"}
              disabled={busy || (unread && !canMutate)}
              onClick={() => actions.run(ids, unread ? "read" : "unread")}
            >
              {unread ? <MailOpen /> : <Mail />}
            </Button>
            <SnoozeMenu onSnooze={(until) => actions.snooze(ids, until)}>
              <Button
                variant="ghost"
                size="icon-sm"
                className="[@media(hover:none)]:hidden"
                aria-label={`Snooze: ${title}`}
                title="Snooze"
              >
                <AlarmClock />
              </Button>
            </SnoozeMenu>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${title}`}>
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuGroup>
                  <DropdownMenuItem
                    disabled={!canMutate || busy}
                    onSelect={() => actions.run(ids, "done")}
                  >
                    <Check />
                    Done
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={busy || (unread && !canMutate)}
                    onSelect={() => actions.run(ids, unread ? "read" : "unread")}
                  >
                    {unread ? <MailOpen /> : <Mail />}
                    {unread ? "Mark read" : "Mark unread on this device"}
                  </DropdownMenuItem>
                  <SnoozeSubmenu onSnooze={(until) => actions.snooze(ids, until)} />
                  <DropdownMenuItem
                    disabled={!canMutate || busy}
                    onSelect={() => actions.run(ids, "unsubscribe")}
                  >
                    <BellOff />
                    Unsubscribe
                  </DropdownMenuItem>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <OpenItems item={item} />
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />
    </div>
  );
}

/** "Open in…" menu entries, shared with the Done and Snoozed lists. */
export function OpenItems({ item }: { item: Notification }) {
  const scope = useTabScope();
  const { href, internal } = notificationTarget(item);
  const islandId = () =>
    scope.tabId ? findTab(getWorkspace().layout, scope.tabId)?.island.id : undefined;
  return (
    <DropdownMenuGroup>
      {internal && (
        <>
          <DropdownMenuItem onSelect={() => openInNewTab(href, { islandId: islandId() })}>
            <SquarePlus />
            Open in new tab
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => openToSide(href, islandId())}>
            <PanelRight />
            Open to the side
          </DropdownMenuItem>
        </>
      )}
      <DropdownMenuItem asChild>
        <a href={notificationGitHubHref(item)} target="_blank" rel="noreferrer">
          <ExternalLink />
          Open on GitHub
        </a>
      </DropdownMenuItem>
    </DropdownMenuGroup>
  );
}
