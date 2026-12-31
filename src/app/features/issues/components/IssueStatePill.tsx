import { IssueStateIcon } from "@/app/features/issues/components/IssueStateIcon";
import { cn } from "@/app/lib/cn";

const CLOSED_AS: Record<string, string> = {
  not_planned: "Not planned",
  duplicate: "Duplicate",
};

/** An issue's state in words. A close that wasn't "completed" says so. */
export function IssueStatePill({
  state,
  reason,
}: {
  state: "open" | "closed";
  reason?: string | null;
}) {
  const open = state === "open";
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center gap-1 rounded-full px-1.5 text-caption font-medium leading-none whitespace-nowrap select-none",
        open
          ? "bg-[color-mix(in_oklab,var(--color-success)_14%,var(--color-bg-subtle))] text-(--color-success)"
          : "bg-(--color-bg-sunken) text-(--color-fg-muted)",
      )}
    >
      <IssueStateIcon state={state} reason={reason} className="size-3 text-current" />
      {open ? "Open" : (CLOSED_AS[reason?.toLowerCase() ?? ""] ?? "Closed")}
    </span>
  );
}
