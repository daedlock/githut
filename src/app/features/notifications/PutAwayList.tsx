import { AlarmClock, CheckCheck, Inbox, MoreHorizontal } from "lucide-react";
import { useMemo, useState } from "react";
import { EmptyState } from "@/app/components/PageState";
import { Button } from "@/app/components/ui/button";
import { ConfirmDialog } from "@/app/components/ui/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu";
import { useListNavigation } from "@/app/hooks/useListNavigation";
import type { Notification } from "./api";
import { OpenItems } from "./InboxList";
import { endSnooze, undoDone } from "./inboxActions";
import { SnoozeMenu } from "./SnoozeMenu";
import { ThreadRow } from "./ThreadRow";
import { DONE_LIMIT, formatSnoozeTime, snooze, useTriageStore } from "./triage";

/** Threads you marked Done or snoozed here, with a way back to the Inbox. */
export function PutAwayList({
  view,
  matches,
}: {
  view: "done" | "snoozed";
  matches: (item: Notification) => boolean;
}) {
  const done = useTriageStore((state) => state.done);
  const leaving = useTriageStore((state) => state.leaving);
  const snoozed = useTriageStore((state) => state.snoozed);
  const [clearing, setClearing] = useState(false);
  useListNavigation();
  const rows = useMemo(
    () =>
      (view === "done"
        ? [...Object.values(leaving), ...done].sort((a, b) => b.at - a.at)
        : Object.values(snoozed)
            .sort((a, b) => a.until - b.until)
            .map(({ item, until }) => ({ item, at: until }))
      ).filter((record) => matches(record.item)),
    [view, done, leaving, snoozed, matches],
  );
  const total =
    view === "done" ? done.length + Object.keys(leaving).length : Object.keys(snoozed).length;

  if (!total)
    return view === "done" ? (
      <EmptyState
        icon={CheckCheck}
        title="Nothing marked done yet"
        description="Notifications you mark done in this browser are listed here, so you can bring one back."
      />
    ) : (
      <EmptyState
        icon={AlarmClock}
        title="Nothing snoozed"
        description="Snoozed notifications wait here until their time, or until something new happens."
      />
    );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4">
        <p className="text-ui text-muted-foreground">
          {view === "done"
            ? `The last ${DONE_LIMIT} you marked done in this browser. GitHub doesn't share its own list.`
            : "Snoozes are kept in this browser. Other devices still show these."}
        </p>
        {view === "done" && (
          <Button variant="ghost" size="sm" onClick={() => setClearing(true)}>
            Clear list
          </Button>
        )}
      </div>
      {rows.length ? (
        <section aria-label={view === "done" ? "Done" : "Snoozed"} className="flex flex-col gap-1">
          {rows.map(({ item, at }) => (
            <div
              key={item.id}
              className="group/bulk relative rounded-lg pl-4 transition-colors hover:bg-muted"
            >
              <ThreadRow
                item={item}
                time={view === "done" ? new Date(at).toISOString() : item.updated_at}
                note={view === "snoozed" && <span>Until {formatSnoozeTime(at)}</span>}
                onOpen={() => {}}
                actions={
                  <>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Move to Inbox: ${item.subject.title}`}
                      title="Move to Inbox"
                      onClick={() => (view === "done" ? undoDone([item.id]) : endSnooze([item.id]))}
                    >
                      <Inbox />
                    </Button>
                    {view === "snoozed" && (
                      <SnoozeMenu
                        onSnooze={(until) =>
                          useTriageStore.setState((state) => snooze(state, [item], until))
                        }
                      >
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Change snooze: ${item.subject.title}`}
                          title="Change snooze"
                        >
                          <AlarmClock />
                        </Button>
                      </SnoozeMenu>
                    )}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Actions for ${item.subject.title}`}
                        >
                          <MoreHorizontal />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-60">
                        <OpenItems item={item} />
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </>
                }
              />
            </div>
          ))}
        </section>
      ) : (
        <p role="status" className="px-4 py-10 text-center text-body text-muted-foreground">
          No notifications here match your filters.
        </p>
      )}
      <ConfirmDialog
        open={clearing}
        onOpenChange={setClearing}
        title="Clear the Done list?"
        description="This forgets which notifications you marked done here. They stay done on GitHub, and you can no longer bring them back."
        confirmLabel="Clear list"
        destructive
        onConfirm={() => useTriageStore.setState({ done: [] })}
      />
    </div>
  );
}
