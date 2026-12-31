import { ChevronRight } from "lucide-react";
import { memo, useMemo } from "react";
import { cn } from "@/app/lib/cn";
import { segments } from "../lib/logView";
import type { LogLine } from "../lib/parseLog";

const LEVEL_TEXT = {
  error: "text-(--color-danger)",
  warning: "text-(--color-warning)",
  notice: "text-(--color-brand)",
  debug: "text-(--color-fg-muted)",
} as const;
const LEVEL_NAME = { error: "Error", warning: "Warning", notice: "Notice", debug: "Debug" };
const LEVEL_BG: Partial<Record<string, string>> = {
  error: "bg-[color-mix(in_oklab,var(--color-danger)_10%,var(--color-code-bg))]",
  warning: "bg-[color-mix(in_oklab,var(--color-warning)_9%,var(--color-code-bg))]",
};

/** The text of a line: colours, links and search matches. */
export const LogText = memo(function LogText({
  line,
  query = "",
  current = false,
  plain = false,
}: {
  line: LogLine;
  query?: string;
  current?: boolean;
  /** Without links, for use inside something that is itself pressed. */
  plain?: boolean;
}) {
  const parts = useMemo(() => segments(line.tokens, query), [line, query]);
  const level = line.kind === "command" ? line.level : undefined;
  return (
    <span
      className={cn(
        level
          ? LEVEL_TEXT[level]
          : line.severity
            ? LEVEL_TEXT[line.severity]
            : line.echo
              ? "text-(--color-brand)"
              : line.kind === "group-start"
                ? "font-medium"
                : undefined,
      )}
    >
      {level ? <span className="font-medium">{LEVEL_NAME[level]}: </span> : null}
      {parts.map((part, i) => {
        const style = {
          color: line.severity ? undefined : part.fg,
          backgroundColor: part.mark ? undefined : part.bg,
          fontWeight: part.bold ? 600 : undefined,
          fontStyle: part.italic ? "italic" : undefined,
          textDecoration: part.underline ? "underline" : undefined,
          opacity: part.dim ? 0.7 : undefined,
        };
        const text = part.mark ? (
          <mark
            key="mark"
            className={cn(
              "rounded-xs text-inherit",
              current
                ? "bg-[color-mix(in_oklab,var(--color-warning)_60%,transparent)]"
                : "bg-[color-mix(in_oklab,var(--color-warning)_28%,transparent)]",
            )}
          >
            {part.content}
          </mark>
        ) : (
          part.content
        );
        return part.href && !plain ? (
          <a
            // biome-ignore lint/suspicious/noArrayIndexKey: a line's parts never move.
            key={i}
            href={part.href}
            target="_blank"
            rel="noopener noreferrer"
            style={style}
            className="underline decoration-current/40 underline-offset-2 hover:decoration-current"
          >
            {text}
          </a>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: a line's parts never move.
          <span key={i} style={style}>
            {text}
          </span>
        );
      })}
    </span>
  );
});

export const LogLineRow = memo(function LogLineRow({
  line,
  index,
  gutter,
  inGroup,
  group,
  wrap,
  timestamps,
  query,
  current,
  selected,
  onSelect,
  onToggleGroup,
}: {
  line: LogLine;
  index: number;
  /** Digits in the last line number. */
  gutter: number;
  inGroup: boolean;
  group?: { open: boolean; size: number };
  wrap: boolean;
  timestamps: boolean;
  query: string;
  current: boolean;
  selected: boolean;
  onSelect: (index: number) => void;
  onToggleGroup: (index: number) => void;
}) {
  const text = <LogText line={line} query={query} current={current} />;
  const level = line.kind === "command" ? line.level : line.severity;
  return (
    <div
      className={cn(
        "flex items-start",
        level && LEVEL_BG[level],
        (selected || current) &&
          "bg-[color-mix(in_oklab,var(--color-brand)_16%,var(--color-code-bg))]",
      )}
    >
      <button
        type="button"
        onClick={() => onSelect(index)}
        aria-label={`Line ${index + 1}`}
        aria-pressed={selected}
        className="shrink-0 cursor-pointer select-none pr-3 pl-3 text-right tabular-nums text-(--color-fg-faint) outline-none hover:text-foreground focus-visible:text-foreground focus-visible:underline"
        style={{ minWidth: `calc(${Math.max(3, gutter)}ch + 24px)` }}
      >
        {index + 1}
      </button>
      {timestamps && line.timestamp ? (
        <time
          dateTime={line.timestamp}
          className="mr-3 shrink-0 select-none tabular-nums text-(--color-fg-faint)"
        >
          {line.timestamp.slice(11, 19)}
        </time>
      ) : null}
      {group ? (
        <button
          type="button"
          aria-expanded={group.open}
          onClick={() => onToggleGroup(index)}
          className="flex min-w-0 flex-1 cursor-pointer items-start gap-1 pr-4 text-left outline-none hover:bg-muted focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <ChevronRight
            aria-hidden
            className={cn(
              "mt-[3px] size-3 shrink-0 text-muted-foreground",
              group.open && "rotate-90",
            )}
          />
          <span className={cn("min-w-0", wrap && "wrap-anywhere whitespace-pre-wrap")}>
            {text}
            {group.open ? null : (
              <span className="ml-2 select-none text-(--color-fg-faint)">
                {group.size.toLocaleString("en-US")} {group.size === 1 ? "line" : "lines"}
              </span>
            )}
          </span>
        </button>
      ) : (
        <span
          className={cn(
            "min-w-0 flex-1 pr-4",
            inGroup && "pl-4",
            wrap ? "wrap-anywhere whitespace-pre-wrap" : "whitespace-pre",
          )}
        >
          {text}
        </span>
      )}
    </div>
  );
});
