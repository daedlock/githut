import { cn } from "@/app/lib/cn";

/** GitHub names an issue type's colour instead of giving a value for it. */
const COLORS: Record<string, string> = {
  BLUE: "var(--color-option-blue)",
  GREEN: "var(--color-option-green)",
  ORANGE: "var(--color-option-orange)",
  PINK: "var(--color-option-pink)",
  PURPLE: "var(--color-option-purple)",
  RED: "var(--color-option-red)",
  YELLOW: "var(--color-option-yellow)",
};

/** The colour of an issue type. REST spells it "red", GraphQL "RED". */
export function IssueTypeDot({ color, className }: { color?: string | null; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("size-2 shrink-0 rounded-full", className)}
      style={{ backgroundColor: COLORS[color?.toUpperCase() ?? ""] ?? "var(--color-fg-muted)" }}
    />
  );
}
