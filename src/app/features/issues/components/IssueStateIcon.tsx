import { CheckCircle2, CircleDot, CircleSlash } from "lucide-react";
import { cn } from "@/app/lib/cn";

/** An issue's state glyph: open (success), completed, or not planned (faint). */
export function IssueStateIcon({
  state,
  reason,
  className,
}: {
  state: "open" | "closed";
  reason?: string | null;
  className?: string;
}) {
  if (state === "open")
    return (
      <CircleDot
        aria-label="Open"
        className={cn("size-4 text-[var(--color-success)]", className)}
      />
    );
  if (
    reason === "not_planned" ||
    reason === "NOT_PLANNED" ||
    reason === "duplicate" ||
    reason === "DUPLICATE"
  )
    return (
      <CircleSlash
        aria-label="Closed as not planned"
        className={cn("size-4 text-[var(--color-fg-faint)]", className)}
      />
    );
  return (
    <CheckCircle2
      aria-label="Closed"
      className={cn("size-4 text-[var(--color-fg-faint)]", className)}
    />
  );
}
