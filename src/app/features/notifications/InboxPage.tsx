import { useNavigate } from "@tanstack/react-router";
import { MailOpen, Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/app/components/ui/button";
import { Container } from "@/app/components/ui/Container";
import { ConfirmDialog } from "@/app/components/ui/confirm-dialog";
import { type ActiveFilter, FilterBar, FilterTrigger } from "@/app/components/ui/filter-bar";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/app/components/ui/input-group";
import { Toggle } from "@/app/components/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "@/app/components/ui/toggle-group";
import { useMyOpenPrs } from "@/app/features/dashboard/hooks";
import { YourWorkView } from "@/app/features/dashboard/YourWorkView";
import { useKeybindings } from "@/app/hooks/useKeybindings";
import { useCanMutate } from "@/app/lib/connectivity";
import { isParticipating, type Notification, notificationPageKey } from "./api";
import {
  activeToSearch,
  feedRepos,
  type InboxSearch,
  inboxFilter,
  matchesText,
  searchToActive,
} from "./filters";
import { InboxList } from "./InboxList";
import { setRead } from "./inboxActions";
import { buildInboxFilterFields } from "./inboxFilterFields";
import { PutAwayList } from "./PutAwayList";
import {
  markEverythingRead,
  useInboxItems,
  useNotificationState,
  useNotifications,
} from "./service";
import { useTriageStore } from "./triage";

export type HomeView = "all" | "snoozed" | "done" | "work" | undefined;

const HEADINGS = { work: "Your work", done: "Done", snoozed: "Snoozed" } as const;

/**
 * Home: the Inbox (Participating, or All at `/?view=all`), what you put away
 * (Snoozed, Done) and Your work at `/?view=work`. One heading and one switch;
 * no navigation bar in the page. The Inbox narrows by text, unread and the
 * filter bar; filters live in the route search and survive switching views.
 */
export function InboxPage({ view, filters = {} }: { view?: HomeView; filters?: InboxSearch }) {
  const navigate = useNavigate();
  const inbox = useInboxFilters(view, filters);
  const snoozed = useTriageStore((state) => Object.keys(state.snoozed).length);
  const patch = useCallback(
    (search: Record<string, unknown>, replace = false) =>
      void navigate({ from: "/", to: "/", search: (prev) => ({ ...prev, ...search }), replace }),
    [navigate],
  );
  const isInbox = !view || view === "all";
  return (
    <div className="min-h-full min-w-0 pb-24">
      <Container className="pt-6">
        <div className="mb-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-baseline gap-3">
              <h1 className="text-heading font-semibold">
                {!view || view === "all" ? "Inbox" : HEADINGS[view]}
              </h1>
              {isInbox && inbox.unread.length > 0 && (
                <span className="text-caption tabular-nums text-muted-foreground">
                  {inbox.unread.length}
                  {inbox.partial && "+"} unread
                </span>
              )}
            </div>
            <ToggleGroup
              type="single"
              size="sm"
              value={view ?? "participating"}
              onValueChange={(next) => {
                if (next) patch({ view: next === "participating" ? undefined : next });
              }}
              aria-label="Home view"
              className="max-w-full overflow-x-auto [scrollbar-width:none]"
            >
              <ToggleGroupItem value="participating">Participating</ToggleGroupItem>
              <ToggleGroupItem value="all">All</ToggleGroupItem>
              <ToggleGroupItem value="snoozed">
                Snoozed{snoozed > 0 && <span className="tabular-nums">{snoozed}</span>}
              </ToggleGroupItem>
              <ToggleGroupItem value="done">Done</ToggleGroupItem>
              <ToggleGroupItem value="work">Your work</ToggleGroupItem>
            </ToggleGroup>
          </div>
          {view !== "work" && (
            <>
              <div className="flex flex-wrap items-center gap-2 rounded-lg bg-muted p-2">
                <TextFilter value={filters.q ?? ""} onChange={(q) => patch({ q }, true)} />
                {isInbox && (
                  <Toggle
                    size="sm"
                    pressed={!!filters.unread}
                    onPressedChange={(on) => patch({ unread: on || undefined })}
                  >
                    Unread
                  </Toggle>
                )}
                <FilterTrigger
                  fields={inbox.fields}
                  active={inbox.active}
                  onChange={(next) => patch(activeToSearch(next))}
                />
                {isInbox && <MarkAllRead view={view} filters={filters} unread={inbox.unread} />}
              </div>
              <FilterBar
                fields={inbox.fields}
                active={inbox.active}
                onChange={(next) => patch(activeToSearch(next))}
              />
            </>
          )}
        </div>
        {(view === "done" || view === "snoozed") && (
          <PutAwayList view={view} matches={inbox.matches} />
        )}
        {isInbox && (
          <InboxList
            participating={!view}
            matches={inbox.matches}
            filterKey={inbox.key}
            onClearFilters={() => patch({ ...activeToSearch([]), q: undefined, unread: undefined })}
            onShowAll={() => patch({ view: "all" })}
          />
        )}
      </Container>
      {view === "work" && <YourWorkView />}
    </div>
  );
}

/** Types into the URL after a pause, so Back skips the half-typed words. */
function TextFilter({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string | undefined) => void;
}) {
  const [text, setText] = useState(value);
  const sent = useRef(value);
  const input = useRef<HTMLInputElement>(null);
  // Changed from outside (Clear filters, Back): follow it.
  useEffect(() => {
    if (value === sent.current) return;
    sent.current = value;
    setText(value);
  }, [value]);
  useEffect(() => {
    if (text.trim() === sent.current) return;
    const timer = setTimeout(() => {
      sent.current = text.trim();
      onChange(sent.current || undefined);
    }, 150);
    return () => clearTimeout(timer);
  }, [text, onChange]);
  useKeybindings(useMemo(() => ({ "/": () => input.current?.focus() }), []));
  return (
    <InputGroup className="h-7 min-w-40 flex-1 @3xl/pane:max-w-80">
      <InputGroupAddon>
        <Search />
      </InputGroupAddon>
      <InputGroupInput
        ref={input}
        type="search"
        aria-label="Filter notifications by text"
        aria-keyshortcuts="/"
        placeholder="Filter by title, repo or #number"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          if (text) setText("");
          else event.currentTarget.blur();
        }}
      />
    </InputGroup>
  );
}

/** What "mark all as read" covers: all of GitHub's Inbox, one repo, or the rows in view. */
export function markAllScope(
  view: HomeView,
  filters: InboxSearch,
): { type: "everything" } | { type: "repo"; repo: string } | { type: "view" } {
  const { repo, type, reason, who, q } = filters;
  if (view !== "all" || type || reason || who || q) return { type: "view" };
  if (!repo) return { type: "everything" };
  return repo.includes(",") || repo.startsWith("-") ? { type: "view" } : { type: "repo", repo };
}

function MarkAllRead({
  view,
  filters,
  unread,
}: {
  view: HomeView;
  filters: InboxSearch;
  unread: Notification[];
}) {
  const [open, setOpen] = useState(false);
  const { canMutate, reason } = useCanMutate();
  const scope = markAllScope(view, filters);
  const count = `${unread.length} unread notification${unread.length === 1 ? "" : "s"}`;
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        className="ml-auto"
        disabled={!canMutate || !unread.length}
        title={reason}
        onClick={() => setOpen(true)}
      >
        <MailOpen data-icon="inline-start" />
        Mark all as read
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Mark all as read?"
        description={
          scope.type === "everything"
            ? "Every notification up to now is marked read on GitHub. They stay in your Inbox until you mark them done."
            : scope.type === "repo"
              ? `Every notification from ${scope.repo} up to now is marked read on GitHub.`
              : `The ${count} in this view ${unread.length === 1 ? "is" : "are"} marked read on GitHub. Others are left alone.`
        }
        confirmLabel="Mark as read"
        onConfirm={async () => {
          if (scope.type === "everything") return markEverythingRead();
          if (scope.type === "repo") return markEverythingRead(scope.repo);
          const { failed } = await setRead(unread.map((item) => item.id));
          if (failed.length)
            throw new Error(`${failed.length} could not be marked read. ${failed[0]!.message}`);
        }}
      />
    </>
  );
}

/** Filter fields, the row predicate and the matching unread threads for one view. */
function useInboxFilters(view: HomeView, filters: InboxSearch) {
  const { data } = useNotifications();
  const items = useInboxItems();
  const localUnread = useNotificationState((state) => state.unread);
  const putAway = useTriageStore((state) =>
    view === "done" ? state.done : view === "snoozed" ? state.snoozed : null,
  );
  const { repo, type, reason, who, q = "", unread: onlyUnread } = filters;
  const active = useMemo<ActiveFilter[]>(
    () => searchToActive({ repo, type, reason, who }),
    [repo, type, reason, who],
  );
  // Only a Who filter needs your authored PRs; Your work shares this cache.
  const myPrs = useMyOpenPrs({ enabled: !!who });
  const { hasNextPage, isFetching, isError, fetchNextPage } = myPrs;
  useEffect(() => {
    // The filter is only right once every one of your open PRs is known.
    if (who && hasNextPage && !isFetching && !isError) void fetchNextPage();
  }, [who, hasNextPage, isFetching, isError, fetchNextPage]);
  const mine = useMemo(
    () =>
      new Set(
        (myPrs.data?.items ?? []).map((pr) =>
          notificationPageKey(`/${pr.ownerRepo.owner}/${pr.ownerRepo.repo}/pull/${pr.number}`),
        ),
      ),
    [myPrs.data],
  );
  const isUnread = useCallback(
    (item: Notification) => item.unread || !!localUnread[item.id],
    [localUnread],
  );
  const inView = useMemo(
    () =>
      putAway
        ? Object.values(putAway).map((record) => record.item)
        : (items?.filter((item) => view === "all" || isParticipating(item)) ?? []),
    [items, view, putAway],
  );
  const matches = useMemo(() => {
    const passes = inboxFilter(active, mine);
    return (item: Notification) =>
      passes(item) && matchesText(item, q) && (!onlyUnread || !!putAway || isUnread(item));
  }, [active, mine, q, onlyUnread, putAway, isUnread]);
  const fields = useMemo(
    () =>
      buildInboxFilterFields({
        repos: feedRepos(inView, isUnread),
        types: [...new Set(inView.map((item) => item.subject.type))],
        reasons: [...new Set(inView.map((item) => item.reason))],
      }),
    [inView, isUnread],
  );
  return {
    active,
    fields,
    matches,
    unread: useMemo(
      () => inView.filter((item) => isUnread(item) && matches(item)),
      [inView, isUnread, matches],
    ),
    /** Older pages may hold more unread threads. */
    partial: !!data?.hasMore,
    key: [repo, type, reason, who, q, onlyUnread].filter(Boolean).join("|"),
  };
}
