import { BadgeCheck, Check, CircleDashed, X } from "lucide-react";
import type { CheckState } from "@/app/hooks/useRepoCommits";
import { cn } from "@/app/lib/cn";

const CHECKS: Record<CheckState, { label: string; icon: typeof Check; tone: string }> = {
  SUCCESS: { label: "Checks passed", icon: Check, tone: "text-[var(--color-success)]" },
  FAILURE: { label: "Checks failed", icon: X, tone: "text-destructive" },
  ERROR: { label: "Checks failed", icon: X, tone: "text-destructive" },
  PENDING: { label: "Checks running", icon: CircleDashed, tone: "text-[var(--color-warning)]" },
  EXPECTED: { label: "Waiting for checks", icon: CircleDashed, tone: "text-muted-foreground" },
};

/** One commit's combined check result; nothing for a commit without checks. */
export function CheckMark({
  state,
  withLabel,
  className,
}: {
  state: CheckState | null | undefined;
  withLabel?: boolean;
  className?: string;
}) {
  if (!state) return null;
  const { label, icon: Icon, tone } = CHECKS[state];
  return (
    <span
      className={cn("inline-flex shrink-0 items-center gap-1.5", className)}
      title={withLabel ? undefined : label}
    >
      <Icon className={cn("size-3.5", tone)} aria-hidden />
      <span className={withLabel ? undefined : "sr-only"}>{label}</span>
    </span>
  );
}

/** GitHub checked this commit's signature. */
export function VerifiedMark({ withLabel }: { withLabel?: boolean }) {
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1.5"
      title="This commit's signature was verified by GitHub"
    >
      <BadgeCheck className="size-3.5 text-[var(--color-success)]" aria-hidden />
      <span className={withLabel ? undefined : "sr-only"}>Verified</span>
    </span>
  );
}
