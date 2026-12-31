import { Link } from "@tanstack/react-router";
import { CheckCircle2, CloudOff, KeyRound, ListFilter } from "lucide-react";
import { Button } from "@/app/components/ui/button";
import { startReauth } from "@/app/lib/auth";
import { useSidebarStore } from "@/app/stores/sidebar";
import { useWorkspaceView } from "@/app/stores/workspaceView";

export function BlockedState({ offline }: { offline: boolean }) {
  return (
    <div role="status" className="flex flex-col items-center gap-3 py-16 text-center">
      {offline ? (
        <CloudOff className="size-8 text-muted-foreground" />
      ) : (
        <KeyRound className="size-8 text-muted-foreground" />
      )}
      <h2 className="text-heading font-medium">
        {offline ? "You're offline" : "Your GitHub sign-in expired"}
      </h2>
      <p className="max-w-sm text-ui text-muted-foreground">
        {offline
          ? "Notifications load when you reconnect."
          : "Sign in again to load notifications. Your tabs stay as they are."}
      </p>
      {!offline && (
        <Button variant="secondary" onClick={startReauth}>
          Sign in again
        </Button>
      )}
    </div>
  );
}

export function CaughtUp({
  hiddenUnread,
  onShowAll,
}: {
  hiddenUnread: number;
  onShowAll: () => void;
}) {
  return (
    <div className="flex flex-col items-center gap-3 py-16 text-center">
      <CheckCircle2 className="size-8 text-muted-foreground" />
      <h2 className="text-heading font-medium">You're all caught up</h2>
      <p className="max-w-sm text-ui text-muted-foreground">
        {hiddenUnread
          ? `${hiddenUnread} unread in All, from repos you watch.`
          : "New notifications will appear here. Pick up your work or browse your repos."}
      </p>
      <div className="mt-2 flex gap-2">
        {hiddenUnread ? (
          <Button variant="secondary" onClick={onShowAll}>
            Show All
          </Button>
        ) : (
          <Button variant="secondary" asChild>
            <Link to="/" search={{ view: "work" }}>
              Your work
            </Link>
          </Button>
        )}
        <Button
          variant="ghost"
          onClick={() => {
            if (useWorkspaceView.getState().narrow)
              useWorkspaceView.getState().setSidebarOpen(true);
            else useSidebarStore.getState().expand();
            requestAnimationFrame(() => {
              const section = document.getElementById("sidebar-your-repos");
              section?.scrollIntoView({ block: "nearest" });
              (section?.querySelector<HTMLElement>("button") ?? section)?.focus();
            });
          }}
        >
          Your repos
        </Button>
      </div>
    </div>
  );
}

export function NoMatches({
  hasMore,
  hiddenUnread,
  onClear,
  onShowAll,
}: {
  hasMore: boolean;
  hiddenUnread: number;
  onClear: () => void;
  onShowAll: () => void;
}) {
  return (
    <div role="status" className="flex flex-col items-center gap-3 py-16 text-center">
      <ListFilter className="size-5 text-(--color-fg-faint)" />
      <p className="max-w-sm text-body text-muted-foreground">
        {hiddenUnread
          ? `No matches here. ${hiddenUnread} unread match in All, from repos you watch.`
          : hasMore
            ? "No matches so far. Older notifications may match."
            : "No notifications match these filters."}
      </p>
      <div className="flex gap-2">
        {hiddenUnread > 0 && (
          <Button variant="secondary" onClick={onShowAll}>
            Show All
          </Button>
        )}
        <Button variant="ghost" onClick={onClear}>
          Clear filters
        </Button>
      </div>
    </div>
  );
}
