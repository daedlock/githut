import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useMemo, useRef } from "react";
import { cn } from "@/app/lib/cn";
import type { CodeLine, CodeLineWithHtml, LineKind } from "./types";
import { FS_BOLD, FS_ITALIC, FS_STRIKETHROUGH, FS_UNDERLINE } from "./types";

const LINE_H = 20; // px — fixed reading rhythm across the 12–14px code-size options
const MAX_H = "75vh";

function fontStyleToCSS(fs: number | undefined): React.CSSProperties {
  if (!fs || fs <= 0) return {};
  return {
    fontStyle: fs & FS_ITALIC ? "italic" : undefined,
    fontWeight: fs & FS_BOLD ? "bold" : undefined,
    textDecoration:
      [fs & FS_UNDERLINE ? "underline" : "", fs & FS_STRIKETHROUGH ? "line-through" : ""]
        .filter(Boolean)
        .join(" ") || undefined,
  };
}

type LineDecoration = {
  kind: LineKind;
  oldNum?: number;
  newNum?: number;
  prefix?: string;
};

export type ActiveLineRange = { start: number; end: number };

export type CodeViewProps = {
  lines: (CodeLine | CodeLineWithHtml)[];
  /** Per-line decoration — if omitted, renders as a plain viewer with sequential line numbers */
  decorations?: LineDecoration[];
  /** Full-file mode highlight map keyed by 1-indexed line number. */
  lineHighlights?: ReadonlyMap<number, LineKind>;
  /** GitHub-style active line/range (for #L12 or #L12-L20 links). */
  activeLineRange?: ActiveLineRange;
  /** Makes line numbers buttons: a click picks a line, shift-click a range. */
  onLineClick?: (line: number, extend: boolean) => void;
  /** Wrap long lines instead of scrolling sideways. */
  wrap?: boolean;
  startLine?: number;
  className?: string;
};

const TAB_COLUMNS = 8;

/** Columns a line takes, near enough to size the scroll area: wide characters count double. */
export function lineColumns(text: string): number {
  let columns = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === 9) columns += TAB_COLUMNS - (columns % TAB_COLUMNS);
    else columns += code < 0x1100 ? 1 : 2;
  }
  return columns;
}

function longestLine(lines: (CodeLine | CodeLineWithHtml)[]): number {
  let longest = 0;
  for (const line of lines) {
    const tokens = "html" in line ? line.tokens : line;
    let text = "";
    for (const token of tokens) text += token.content;
    longest = Math.max(longest, lineColumns(text));
  }
  return longest;
}

export function CodeView({
  lines,
  decorations,
  lineHighlights,
  activeLineRange,
  onLineClick,
  wrap = false,
  startLine = 1,
  className,
}: CodeViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const isDiff = !!decorations;

  const virtualizer = useVirtualizer({
    count: lines.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => LINE_H,
    overscan: 12,
  });

  const containerH = Math.min(lines.length * LINE_H, window.innerHeight * 0.75);
  const activeStart = activeLineRange?.start;
  const activeEnd = activeLineRange?.end;

  // Rows are positioned, so they can't widen the scroll area themselves.
  const columns = useMemo(() => (wrap ? 0 : longestLine(lines)), [lines, wrap]);
  const digits = String(startLine + lines.length).length;
  // Picking a line in view must not move the code under the pointer.
  const clicked = useRef<number>(undefined);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a wrap change remeasures every row.
  useEffect(() => virtualizer.measure(), [wrap, virtualizer]);

  useEffect(() => {
    const own = clicked.current;
    clicked.current = undefined;
    if (own !== undefined && (own === activeStart || own === activeEnd)) return;
    if (!activeStart || lines.length === 0) return;
    const targetIndex = Math.min(
      Math.max(activeStart - startLine, 0),
      Math.max(lines.length - 1, 0),
    );
    virtualizer.scrollToIndex(targetIndex, { align: "center" });
  }, [activeStart, activeEnd, lines.length, startLine, virtualizer]);

  return (
    <div
      ref={scrollRef}
      className={cn(
        "overflow-auto bg-[var(--color-code-bg)] text-code",
        "font-feature-settings-code",
        className,
      )}
      style={{
        height: containerH,
        maxHeight: MAX_H,
        // Force the code-font token inline so Tailwind's @layer utilities cascade
        // (which body's unlayered font-family: var(--font-sans) can outrank)
        // can never steal the code viewer's font.
        fontFamily: "var(--font-code)",
      }}
    >
      <div
        style={{
          height: virtualizer.getTotalSize(),
          position: "relative",
          minWidth: "100%",
          width: wrap
            ? undefined
            : `calc(${columns}ch + ${isDiff ? "7rem" : `${digits}ch + 4rem`})`,
        }}
      >
        {virtualizer.getVirtualItems().map((item) => {
          const line = lines[item.index];
          const dec = decorations?.[item.index];
          const lineNum = startLine + item.index;
          const kind = dec?.kind ?? lineHighlights?.get(lineNum) ?? "context";
          const isActiveLine =
            !!activeStart && !!activeEnd && lineNum >= activeStart && lineNum <= activeEnd;

          return (
            <div
              key={item.key}
              id={!isDiff ? `L${lineNum}` : undefined}
              data-index={item.index}
              ref={wrap ? virtualizer.measureElement : undefined}
              style={{
                position: "absolute",
                top: item.start,
                left: 0,
                right: 0,
                height: wrap ? undefined : LINE_H,
                minHeight: LINE_H,
                lineHeight: `${LINE_H}px`,
              }}
              className={cn(
                "flex border-l-[3px] border-l-transparent select-text",
                kind === "added" && "border-l-[var(--diff-add-marker)] bg-[var(--diff-add-bg)]",
                kind === "removed" && "border-l-[var(--diff-del-marker)] bg-[var(--diff-del-bg)]",
                isActiveLine &&
                  "bg-[color-mix(in_oklab,var(--color-brand)_16%,var(--color-code-bg))]",
              )}
            >
              {/* line number(s) */}
              {isDiff ? (
                <span className="flex flex-shrink-0 select-none">
                  <span className="w-10 text-right pr-2 text-[var(--color-fg-faint)] opacity-60">
                    {dec?.oldNum ?? ""}
                  </span>
                  <span className="w-10 text-right pr-3 text-[var(--color-fg-faint)] opacity-60">
                    {dec?.newNum ?? ""}
                  </span>
                </span>
              ) : (
                // Opaque behind the tint: long lines scroll underneath it.
                <span className="sticky left-0 z-10 shrink-0 select-none bg-[var(--color-code-bg)]">
                  <LineNumber
                    line={lineNum}
                    digits={digits}
                    onClick={
                      onLineClick &&
                      ((extend) => {
                        clicked.current = lineNum;
                        onLineClick(lineNum, extend);
                      })
                    }
                    className={cn(
                      "text-[var(--color-fg-faint)]",
                      kind === "added" && "bg-[var(--diff-add-gutter)] text-muted-foreground",
                      kind === "removed" && "bg-[var(--diff-del-gutter)] text-muted-foreground",
                      isActiveLine &&
                        "bg-[color-mix(in_oklab,var(--color-brand)_16%,var(--color-code-bg))] text-foreground",
                    )}
                  />
                </span>
              )}

              {/* diff prefix */}
              {isDiff && (
                <span
                  className={cn(
                    "w-4 flex-shrink-0 select-none text-center",
                    kind === "added" && "text-[var(--color-success)]",
                    kind === "removed" && "text-[var(--color-danger)]",
                    kind === "context" && "text-[var(--color-fg-faint)]",
                  )}
                >
                  {kind === "added" ? "+" : kind === "removed" ? "−" : " "}
                </span>
              )}

              {/* code tokens */}
              <span
                className={cn(
                  "min-w-0",
                  wrap ? "whitespace-pre-wrap [overflow-wrap:anywhere]" : "whitespace-pre",
                )}
              >
                {line && "html" in line ? (
                  // biome-ignore lint/security/noDangerouslySetInnerHtml: HTML is generated by our trusted Shiki pipeline.
                  <span dangerouslySetInnerHTML={{ __html: line.html }} />
                ) : (
                  line?.map(
                    (token: { content: string; color?: string; fontStyle?: number }, i: number) => {
                      return (
                        <span
                          // biome-ignore lint/suspicious/noArrayIndexKey: Token order is stable within a rendered code line.
                          key={i}
                          style={{
                            color: token.color,
                            ...fontStyleToCSS(token.fontStyle),
                          }}
                        >
                          {token.content}
                        </span>
                      );
                    },
                  )
                )}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Out of the tab order: a file has thousands of these. "Go to line" in the
 * file header is the keyboard way in.
 */
function LineNumber({
  line,
  digits,
  onClick,
  className,
}: {
  line: number;
  digits: number;
  onClick?: (extend: boolean) => void;
  className?: string;
}) {
  const style = { width: `calc(${Math.max(digits, 2)}ch + 2.25rem)` };
  const classes = cn("flex h-full items-start justify-end pr-5 tabular-nums", className);
  if (!onClick)
    return (
      <span className={classes} style={style}>
        {line}
      </span>
    );
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={`Select line ${line}`}
      // A shift-click would otherwise select the text in between.
      onMouseDown={(e) => e.shiftKey && e.preventDefault()}
      onClick={(e) => onClick(e.shiftKey)}
      className={cn(classes, "cursor-pointer hover:text-foreground")}
      style={style}
    >
      {line}
    </button>
  );
}
