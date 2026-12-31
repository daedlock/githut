import { AlarmClock, Check, ChevronLeft, ChevronRight, Inbox, X } from "lucide-react";
import { type ReactNode, useMemo } from "react";
import { toast } from "sonner";
import { Button } from "@/app/components/ui/button";
import { Kbd } from "@/app/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/app/components/ui/tooltip";
import type { Notification } from "@/app/features/notifications/api";
import { reasonLabel } from "@/app/features/notifications/filters";
import {
  endSnooze,
  markDone,
  snoozeThreads,
  undoDone,
} from "@/app/features/notifications/inboxActions";
import { SnoozeMenu } from "@/app/features/notifications/SnoozeMenu";
import { useInboxItems } from "@/app/features/notifications/service";
import { formatSnoozeTime, UNDO_WINDOW_MS } from "@/app/features/notifications/triage";
import {
  closeTriageBar,
  entryForPage,
  markOpened,
  neighbourEntry,
  type TriageEntry,
  useTriageSession,
} from "@/app/features/notifications/triageSession";
import { useKeybindings } from "@/app/hooks/useKeybindings";
import { useCanMutate } from "@/app/lib/connectivity";
import { navigateTab } from "@/app/lib/tabActions";
import type { Tab } from "@/app/workspace/model";

/**
 * Under the breadcrumb of a page you opened from the Inbox: where you are in
 * the list, and the way to finish this one and move on without going back.
 */
export function InboxStrip({ tab, focused }: { tab: Tab; focused: boolean }) {
  const session = useTriageSession();
  const entry = entryForPage(session, tab.href);
  if (!entry) return null;
  return <Strip key={entry.id} entry={entry} tab={tab} focused={focused} />;
}

function Strip({ entry, tab, focused }: { entry: TriageEntry; tab: Tab; focused: boolean }) {
  const { entries, inboxHref } = useTriageSession();
  const items = useInboxItems();
  const { canMutate, reason } = useCanMutate();
  const item = items?.find((other) => other.id === entry.id);
  const remaining = useMemo(() => new Set(items?.map((other) => other.id)), [items]);
  const previous = neighbourEntry(entries, entry.id, remaining, -1);
  const next = neighbourEntry(entries, entry.id, remaining, 1);

  const open = (target: TriageEntry | undefined) => {
    if (target) markOpened(target.id);
    navigateTab(tab, target?.href ?? inboxHref);
  };
  /** Puts this one away, moves on, and offers the way back. */
  const leave = (message: string, undo: () => void) => {
    open(next ?? previous);
    closeTriageBar(entry.id);
    toast(message, {
      description: item?.subject.title,
      duration: UNDO_WINDOW_MS,
      action: {
        label: "Undo",
        onClick: () => {
          undo();
          markOpened(entry.id);
          navigateTab(tab, entry.href);
        },
      },
    });
  };
  const done = (thread: Notification) => {
    markDone([thread]);
    leave("Done", () => undoDone([thread.id]));
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: `open` and `done` only read what's listed here
  const keys = useMemo(() => {
    const map: Record<string, () => void> = {};
    if (!focused) return map;
    if (item && canMutate) map["alt+e"] = () => done(item);
    if (next) map["alt+j"] = () => open(next);
    if (previous) map["alt+k"] = () => open(previous);
    return map;
  }, [focused, item, canMutate, next, previous, tab.id]);
  useKeybindings(keys);

  const position = entries.findIndex((other) => other.id === entry.id) + 1;
  return (
    <nav
      aria-label="Inbox"
      className="flex h-10 shrink-0 items-center gap-1 border-b border-border bg-muted px-2 text-ui"
    >
      <Button
        variant="ghost"
        size="sm"
        onClick={() => navigateTab(tab, inboxHref)}
        title="Back to the Inbox"
      >
        <Inbox data-icon="inline-start" />
        Inbox
      </Button>
      <span className="min-w-0 flex-1 truncate text-muted-foreground">
        <span className="tabular-nums">
          {position} of {entries.length}
        </span>
        <span className="@max-md:hidden">
          {" · "}
          {item ? reasonLabel(item.reason) : "No longer in your Inbox"}
        </span>
      </span>
      <StripTip label="Previous notification" keys="Alt K">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Previous notification"
          aria-keyshortcuts="Alt+K"
          disabled={!previous}
          onClick={() => open(previous)}
        >
          <ChevronLeft />
        </Button>
      </StripTip>
      <StripTip label="Next notification" keys="Alt J">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Next notification"
          aria-keyshortcuts="Alt+J"
          disabled={!next}
          onClick={() => open(next)}
        >
          <ChevronRight />
        </Button>
      </StripTip>
      {item && (
        <>
          <SnoozeMenu
            onSnooze={(until) => {
              snoozeThreads([item], until);
              leave(`Snoozed until ${formatSnoozeTime(until)}`, () => endSnooze([item.id]));
            }}
          >
            <Button variant="ghost" size="icon-sm" aria-label="Snooze" title="Snooze">
              <AlarmClock />
            </Button>
          </SnoozeMenu>
          <StripTip
            label={reason ?? (next || previous ? "Done, then the next one" : "Done")}
            keys="Alt E"
          >
            <Button
              variant="outline"
              size="sm"
              aria-keyshortcuts="Alt+E"
              disabled={!canMutate}
              onClick={() => done(item)}
            >
              <Check data-icon="inline-start" />
              {next || previous ? "Done and next" : "Done"}
            </Button>
          </StripTip>
        </>
      )}
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Hide Inbox bar"
        title="Hide"
        onClick={() => closeTriageBar(entry.id)}
      >
        <X />
      </Button>
    </nav>
  );
}

function StripTip({ label, keys, children }: { label: string; keys: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="bottom" className="flex items-center gap-1.5">
        {label}
        {keys.split(" ").map((key) => (
          <Kbd key={key}>{key}</Kbd>
        ))}
      </TooltipContent>
    </Tooltip>
  );
}
