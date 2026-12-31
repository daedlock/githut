import { CheckCircle2, CircleDot, type LucideIcon } from "lucide-react";
import type { ComponentType, SVGProps } from "react";
import { cn } from "@/app/lib/cn";

export type StateFilter = "open" | "closed";

type IconType = LucideIcon | ComponentType<SVGProps<SVGSVGElement> & { className?: string }>;

type StateTabProps = {
  count: number | undefined;
  isActive: boolean;
  onClick: () => void;
} & (
  | { state: StateFilter; icon?: never; label?: never; activeTone?: never }
  | {
      state?: never;
      icon: IconType;
      label: string;
      /** Icon colour while active (state colour); muted when omitted. */
      activeTone?: string;
    }
);

/**
 * The toolbar's state tab (Open / Closed, Active / Archived…). Issues pass
 * `state`; other lists pass their own icon, label and active tone.
 */
export function StateTab(props: StateTabProps) {
  const { count, isActive, onClick } = props;
  const Icon = props.state ? (props.state === "open" ? CircleDot : CheckCircle2) : props.icon;
  const label = props.state ?? props.label;
  const activeIconTone = props.state
    ? props.state === "open"
      ? "text-[var(--color-success)]"
      : "text-muted-foreground"
    : (props.activeTone ?? "text-muted-foreground");
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={isActive}
      className={cn(
        "inline-flex items-center gap-1.5 px-2.5 py-1.5 text-caption rounded-md",
        "outline-none transition-colors",
        "focus-visible:ring-1 focus-visible:ring-ring",
        isActive ? "font-semibold text-foreground" : "text-muted-foreground hover:text-foreground",
      )}
    >
      <Icon className={cn("size-4", isActive ? activeIconTone : "text-[var(--color-fg-faint)]")} />
      {count !== undefined && <span className="tabular-nums">{count.toLocaleString()}</span>}
      <span className="capitalize">{label}</span>
    </button>
  );
}
