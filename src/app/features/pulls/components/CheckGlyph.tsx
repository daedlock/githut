import { Ban, Check, Loader2, type LucideIcon, Minus, X } from "lucide-react";
import type { CheckBucket } from "@/app/features/pulls/lib/checkSummary";
import { cn } from "@/app/lib/cn";

const GLYPH: Record<CheckBucket, { Icon: LucideIcon; tone: string; label: string }> = {
  passing: { Icon: Check, tone: "text-(--color-success)", label: "Passed" },
  failing: { Icon: X, tone: "text-(--color-danger)", label: "Failing" },
  pending: {
    Icon: Loader2,
    tone: "animate-spin text-(--color-warning) motion-reduce:animate-none",
    label: "Running",
  },
  cancelled: { Icon: Ban, tone: "text-muted-foreground", label: "Cancelled" },
  skipped: { Icon: Minus, tone: "text-(--color-fg-faint)", label: "Skipped" },
};

export const bucketLabel = (bucket: CheckBucket) => GLYPH[bucket].label;

/** A check's result as one bare mark, the same everywhere checks are shown. */
export function CheckGlyph({ bucket, className }: { bucket: CheckBucket; className?: string }) {
  const { Icon, tone, label } = GLYPH[bucket];
  return (
    <Icon
      role="img"
      aria-label={label}
      className={cn("size-4 shrink-0", tone, className)}
      strokeWidth={2.5}
    />
  );
}
