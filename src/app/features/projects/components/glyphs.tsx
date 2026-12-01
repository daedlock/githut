/**
 * Project glyphs (docs/design/projects.md §4): status, priority, option dot,
 * item state. Only glyphs carry colour; text never does.
 */
import { FileText, Lock } from "lucide-react";
import { memo } from "react";
import { IssueStateIcon } from "@/app/features/issues/components/IssueStateIcon";
import { PrStateIcon } from "@/app/features/pulls/components/PrStatePill";
import { cn } from "@/app/lib/cn";
import type { Field, ItemContent, OptionColor } from "../data/types";
import { optionColorVar, priorityRank, statusKind } from "../model/schema";

const R = 5.25; // ring radius in a 14px box
const PIE_R = 2.6;
const PIE_C = 2 * Math.PI * PIE_R;

/** Linear-style status glyph: progress, not decoration. 14px in a 16px box. */
export const ProjectStatusIcon = memo(function ProjectStatusIcon({
  field,
  optionId,
  className,
}: {
  field: Field;
  optionId: string | undefined;
  className?: string;
}) {
  const { kind, fraction } = statusKind(field, optionId);
  const option = field.options?.find((o) => o.id === optionId);
  const label = option?.name ?? `No ${field.name}`;
  const color =
    kind === "none" || kind === "canceled"
      ? "var(--color-fg-faint)"
      : optionColorVar(option?.color);
  return (
    <span
      role="img"
      aria-label={label}
      className={cn("inline-flex size-4 shrink-0 items-center justify-center", className)}
    >
      <svg viewBox="0 0 14 14" className="size-3.5" style={{ color }} aria-hidden="true">
        {kind === "none" || kind === "backlog" ? (
          <circle
            cx="7"
            cy="7"
            r={R}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeDasharray="2.2 1.9"
          />
        ) : kind === "done" || kind === "canceled" ? (
          <>
            <circle cx="7" cy="7" r="6" fill="currentColor" />
            {kind === "done" ? (
              <path
                d="M4.4 7.2 6.2 9l3.4-3.6"
                fill="none"
                stroke="var(--color-bg)"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ) : (
              <path
                d="M5 5l4 4M9 5 5 9"
                fill="none"
                stroke="var(--color-bg)"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            )}
          </>
        ) : (
          <>
            <circle cx="7" cy="7" r={R} fill="none" stroke="currentColor" strokeWidth="1.5" />
            <circle
              cx="7"
              cy="7"
              r={PIE_R}
              fill="none"
              stroke="currentColor"
              strokeWidth={PIE_R * 2}
              strokeDasharray={PIE_C}
              strokeDashoffset={PIE_C * (1 - fraction)}
              transform="rotate(-90 7 7)"
              className="transition-[stroke-dashoffset] duration-120 ease-snappy motion-reduce:transition-none"
            />
          </>
        )}
      </svg>
    </span>
  );
});

/** Linear priority bars. Urgent is a filled square with "!", none is "···". */
export const PriorityIcon = memo(function PriorityIcon({
  field,
  optionId,
  className,
}: {
  field: Field;
  optionId: string | undefined;
  className?: string;
}) {
  const rank = priorityRank(field, optionId);
  const label = field.options?.find((o) => o.id === optionId)?.name ?? `No ${field.name}`;
  return (
    <span
      role="img"
      aria-label={label}
      className={cn("inline-flex size-4 shrink-0 items-center justify-center", className)}
    >
      <svg viewBox="0 0 14 14" className="size-3.5" aria-hidden="true">
        {rank === null ? (
          <g fill="var(--color-fg-faint)">
            <rect x="2" y="6.25" width="2" height="1.5" rx=".5" />
            <rect x="6" y="6.25" width="2" height="1.5" rx=".5" />
            <rect x="10" y="6.25" width="2" height="1.5" rx=".5" />
          </g>
        ) : rank === 0 ? (
          <>
            <rect x="1.5" y="1.5" width="11" height="11" rx="2.5" fill="var(--color-danger)" />
            <path d="M7 4v3.6" stroke="var(--color-bg)" strokeWidth="1.6" strokeLinecap="round" />
            <circle cx="7" cy="9.9" r=".95" fill="var(--color-bg)" />
          </>
        ) : (
          <g className="text-muted-foreground">
            {[0, 1, 2].map((bar) => (
              <rect
                key={bar}
                x={2 + bar * 4}
                y={9 - bar * 3}
                width="2.5"
                height={3 + bar * 3}
                rx=".75"
                fill="currentColor"
                opacity={bar < 4 - rank ? 1 : 0.28}
              />
            ))}
          </g>
        )}
      </svg>
    </span>
  );
});

export function OptionDot({
  color,
  className,
}: {
  color: OptionColor | null | undefined;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn("inline-block size-1.5 shrink-0 rounded-full", className)}
      style={{ backgroundColor: optionColorVar(color) }}
    />
  );
}

/** 12px issue/PR state, or nothing for open items (the ID cell's reserved slot). */
export function ItemStateGlyph({ content }: { content: ItemContent }) {
  if (content.type === "PullRequest") {
    const state =
      content.state === "MERGED" ? "merged" : content.state === "CLOSED" ? "closed" : null;
    return state ? <PrStateIcon state={state} size={3} /> : null;
  }
  if (content.type === "Issue" && content.state === "CLOSED")
    return <IssueStateIcon state="closed" reason={content.stateReason} className="size-3" />;
  return null;
}

/** The leading glyph for a restricted (redacted) item, in the status slot. */
export function RestrictedGlyph() {
  return (
    <span
      className="inline-flex size-4 shrink-0 items-center justify-center"
      role="img"
      aria-label="Restricted item"
    >
      <Lock className="size-3 text-(--color-fg-faint)" aria-hidden />
    </span>
  );
}

/**
 * A meta separator as its own flex child, so the gaps on both sides come from
 * the container's `gap-*` and stay equal (a "· x" string can't).
 */
export function MetaDot() {
  return (
    <span aria-hidden className="text-caption font-normal text-(--color-fg-faint)">
      ·
    </span>
  );
}

/** `repo#n` (owner dropped when it matches the project owner), or "Draft". */
export function itemIdentifier(content: ItemContent, projectOwner: string) {
  if (content.type === "DraftIssue") return "Draft";
  if (content.type === "Redacted" || !content.repository || content.number == null) return "";
  const repo =
    content.repository.owner.toLowerCase() === projectOwner.toLowerCase()
      ? content.repository.name
      : content.repository.nameWithOwner;
  return `${repo}#${content.number}`;
}

export function ItemId({
  content,
  projectOwner,
  className,
  reserveSlot = true,
}: {
  content: ItemContent;
  projectOwner: string;
  className?: string;
  /** Lists reserve the state slot so IDs align down the column; cards don't. */
  reserveSlot?: boolean;
}) {
  const id = itemIdentifier(content, projectOwner);
  const closed = content.state === "CLOSED" || content.state === "MERGED";
  return (
    <span
      className={cn(
        "flex min-w-0 items-center gap-1 text-caption text-muted-foreground",
        className,
      )}
    >
      {(reserveSlot || closed) && (
        <span className="flex w-3 shrink-0 justify-center">
          <ItemStateGlyph content={content} />
        </span>
      )}
      {content.type === "DraftIssue" ? (
        <span className="flex items-center gap-1 truncate">
          <FileText aria-hidden className="size-3 shrink-0 text-(--color-fg-faint)" />
          Draft
        </span>
      ) : (
        <span className="truncate font-mono">{id}</span>
      )}
    </span>
  );
}
