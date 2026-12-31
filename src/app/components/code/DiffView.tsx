import { ArrowDownToLine, ArrowUpToLine, Loader2, Plus, UnfoldVertical } from "lucide-react";
import {
  type ComponentType,
  createContext,
  Fragment,
  memo,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button } from "@/app/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/app/components/ui/tooltip";
import { useRepoFile } from "@/app/hooks/useRepoFile";
import { cn } from "@/app/lib/cn";
import { tabScrollContainer } from "@/app/lib/tabScope";
import { commentableLines, type DiffSide, type LineAnchor, lineKey } from "./diffLines";
import { useDiffPrefs } from "./diffPrefs";
import {
  buildDiffRows,
  type DiffRowModel,
  type Expansion,
  gapsOf,
  type HunkGap,
  type LineCell,
  revealGap,
} from "./diffRows";
import { hideWhitespaceChanges } from "./lineDiff";
import { countChanges, type DiffHunk, type DiffLine, parseUnifiedDiff } from "./parseDiff";
import type { CodeLine, CodeLineWithHtml, CodeToken } from "./types";
import { FS_BOLD, FS_ITALIC, FS_STRIKETHROUGH, FS_UNDERLINE } from "./types";
import { useCodeTokens } from "./useCodeTokens";
import { computeLinePairs, type WordSegment, wordDiff } from "./wordDiff";

/** Context lines one press of an expand button adds. */
const EXPAND_STEP = 20;
/** A gap this small opens whole. Larger ones open from either end. */
const EXPAND_ALL_MAX = 500;
/** Rows drawn before "Show more": past this, mounting them blocks the page. */
const MAX_ROWS = 2000;
/** Rows drawn together as they near the screen. */
const BLOCK_ROWS = 80;
const ROW_HEIGHT = 20;
/** Highlighting is synchronous, so very long diffs and minified lines stay plain. */
const MAX_HIGHLIGHT_LINES = 6000;
const MAX_LINE_LENGTH = 2000;
/** Word diffs grow with the square of the line. */
const MAX_WORD_DIFF_LENGTH = 1000;

// ── Component ────────────────────────────────────────────────────────────────

export type DiffMode = "unified" | "split";

export const DiffModeContext = createContext<DiffMode>("split");
export function useDiffMode() {
  return useContext(DiffModeContext);
}

/** What a file's review comments mean for its lines. */
export type FileReview = {
  /** Lines with something under them, by `lineKey`. */
  lines: ReadonlySet<string>;
  /** The lines the open composer is about. */
  highlight?: LineAnchor | null;
  /** Lines that take a new comment. Missing: no line does. */
  canComment?: (side: DiffSide, line: number) => boolean;
};

export type DiffReviewHooks = {
  /** Subscribe to the file's comments, given the lines on screen. Called as a hook. */
  useFile: (shown: ReadonlyMap<string, number>) => FileReview;
  /** Threads, pending comments and composer under one line. */
  LineSection: ComponentType<{ side: DiffSide; line: number }>;
  /** Everything about the file that no visible line can hold. */
  FileSection: ComponentType<{ shown: ReadonlyMap<string, number> }>;
  /** Missing: no comments here, whatever `canComment` says. */
  onAddComment?: (anchor: LineAnchor, options?: { extend?: boolean }) => void;
  /** Open a composer for the file as a whole. Missing: not offered. */
  onCommentFile?: () => void;
};

export type DiffViewProps = {
  /** The unified-diff text — typically the `patch` field from GitHub's files API. */
  patch: string | null | undefined;
  /** Language hint for syntax highlighting. Omit to render plain. */
  lang?: string;
  /** "unified" stacks +/- inline; "split" is side-by-side with aligned rows. */
  mode?: DiffMode;
  className?: string;
  /** Opt-in review mode hooks. */
  review?: DiffReviewHooks;
  /** Expansion context — when all four are present, the gaps between hunks
   *  offer more lines, read from the file at `headRef`: context is the same
   *  in both versions. */
  owner?: string;
  repo?: string;
  path?: string;
  headRef?: string;
};

const NO_REVIEW: FileReview = { lines: new Set() };
const useNoReview: DiffReviewHooks["useFile"] = () => NO_REVIEW;

type Column = "old" | "new";
/** Rows being picked for a comment. In split view one column, in unified both. */
type Drag = { from: number; to: number; column: Column };

export const DiffView = memo(function DiffView({
  patch,
  lang = "text",
  mode = "unified",
  className,
  review,
  owner,
  repo,
  path,
  headRef,
}: DiffViewProps) {
  const wrap = useDiffPrefs((s) => s.wrap) || mode === "split";
  const hideWhitespace = useDiffPrefs((s) => s.hideWhitespace);
  const [showWhitespace, setShowWhitespace] = useState(false);
  const allHunks = useMemo(() => parseUnifiedDiff(patch), [patch]);
  const hunks = useMemo(
    () => (hideWhitespace && !showWhitespace ? hideWhitespaceChanges(allHunks) : allHunks),
    [allHunks, hideWhitespace, showWhitespace],
  );
  const shown = useMemo(() => commentableLines(hunks), [hunks]);
  // Fixed for the life of a file: `review` is one object per file.
  const useFile = review?.useFile ?? useNoReview;
  const { lines: commented, highlight, canComment } = useFile(shown);

  // Virtual old/new sources: a hunk's lexer state carries across its lines and
  // resets where the file between hunks was left out.
  const sources = useMemo(() => buildSources(hunks), [hunks]);
  const plain = useMemo(
    () =>
      hunks.reduce((n, h) => n + h.lines.length, 0) > MAX_HIGHLIGHT_LINES ||
      hunks.some((h) => h.lines.some((l) => l.content.length > MAX_LINE_LENGTH)),
    [hunks],
  );
  const shownLang = plain ? "text" : lang;
  const { data: oldTokens } = useCodeTokens(sources.oldSource, shownLang, sources.oldChunkStarts);
  const { data: newTokens } = useCodeTokens(sources.newSource, shownLang, sources.newChunkStarts);

  // Lines revealed in each gap: before the first hunk, between hunks, and after
  // the last one.
  const [expansion, setExpansion] = useState<Expansion>({});
  const canExpand = !!owner && !!repo && !!path && !!headRef;
  const wantsFile = Object.keys(expansion).length > 0;
  const fileQuery = useRepoFile(owner ?? "", repo ?? "", path ?? "", headRef, {
    enabled: canExpand && wantsFile,
  });
  const fileText = fileQuery.data?.kind === "text" ? fileQuery.data.content : undefined;
  const fileLines = useMemo(
    () => (fileText === undefined ? null : fileText.replace(/\n$/, "").split("\n")),
    [fileText],
  );
  const { data: fileTokens } = useCodeTokens(
    fileText ?? "",
    (fileLines?.length ?? 0) > MAX_HIGHLIGHT_LINES ? "text" : lang,
  );

  const gaps = useMemo(
    () => gapsOf(hunks, canExpand, fileLines?.length),
    [hunks, canExpand, fileLines],
  );
  const rows = useMemo(
    () => buildDiffRows({ hunks, gaps, expansion, fileLines, split: mode === "split" }),
    [hunks, gaps, expansion, fileLines, mode],
  );
  const words = useMemo(() => wordDiffs(hunks), [hunks]);

  // A comment past the limit raises it, so navigation always has a target.
  const [limit, setLimit] = useState(MAX_ROWS);
  const lastCommented = useMemo(() => {
    if (rows.length <= limit || commented.size === 0) return 0;
    return rows.findLastIndex((r) => rowKeys(r).some((k) => commented.has(k))) + 1;
  }, [rows, limit, commented]);
  const visible = Math.max(limit, lastCommented);

  const digits = useMemo(() => {
    const last = hunks[hunks.length - 1];
    if (!last) return 1;
    const max = Math.max(
      last.oldStart + last.oldLines,
      last.newStart + last.newLines,
      wantsFile ? (fileLines?.length ?? 0) : 0,
    );
    return String(max).length;
  }, [hunks, fileLines, wantsFile]);

  const rootRef = useRef<HTMLDivElement>(null);
  const { drag, handlers } = useLinePicker({
    rows,
    split: mode === "split",
    canComment,
    onPick: review?.onAddComment,
    rootRef,
  });
  const picked = useMemo(
    () => (drag ? null : highlight ? rowsInAnchor(rows, highlight) : null),
    [drag, highlight, rows],
  );
  const selection = drag
    ? { from: Math.min(drag.from, drag.to), to: Math.max(drag.from, drag.to), column: drag.column }
    : picked;
  const isSelected = (index: number, column: Column) =>
    !!selection &&
    index >= selection.from &&
    index <= selection.to &&
    (mode === "unified" || column === selection.column);

  // One tab stop for the whole file; arrow keys move between lines.
  const firstStop = useMemo(
    () =>
      canComment
        ? rows.findIndex((r) => r.type === "line" && cellAnchor(r, "new", mode === "split") != null)
        : -1,
    [rows, canComment, mode],
  );

  if (!patch) return null;

  const tokensFor = (cell: LineCell, side: Column): CodeLineWithHtml => {
    if (cell.expanded) return fileTokens?.[cell.num! - 1] ?? plainTokens(cell.line.content);
    return side === "old"
      ? tokensForOld(cell.line, oldTokens ?? [], sources.oldLineMap)
      : tokensForNew(cell.line, newTokens ?? [], sources.newLineMap);
  };
  const LineSection = review?.LineSection;
  const sectionFor = (side: DiffSide, num: number | undefined): ReactNode =>
    LineSection && num != null && commented.has(lineKey(side, num)) ? (
      <LineSection side={side} line={num} />
    ) : null;
  const FileSection = review?.FileSection;

  function expand(gap: HunkGap, from: "above" | "below" | "all") {
    setExpansion((prev) => ({
      ...prev,
      [gap.index]: revealGap(gap, prev[gap.index], from, EXPAND_STEP),
    }));
  }

  const renderRow = (row: DiffRowModel, index: number) => {
    if (row.type === "gap") {
      return (
        <GapBar
          key={row.key}
          gap={row.gap}
          hidden={row.hidden}
          header={row.hunk}
          showNumbers={hunks.length > 1}
          loading={wantsFile && fileQuery.isLoading}
          failed={wantsFile && (fileQuery.isError || (!!fileQuery.data && fileText === undefined))}
          onRetry={() => void fileQuery.refetch()}
          onExpand={expand}
        />
      );
    }
    const { left, right } = row;
    if (mode === "split") {
      const leftSection = sectionFor("LEFT", left?.expanded ? undefined : left?.num);
      const rightSection = sectionFor("RIGHT", right?.expanded ? undefined : right?.num);
      return (
        <Fragment key={row.key}>
          <div className="grid grid-cols-2" data-diff-row={index}>
            {(["old", "new"] as const).map((column) => {
              const cell = column === "old" ? left : right;
              return cell ? (
                <SplitCell
                  key={column}
                  column={column}
                  kind={cell.line.kind}
                  num={cell.num}
                  tokens={tokensFor(cell, column)}
                  rawText={cell.line.content}
                  emphasis={words.get(cell.line)}
                  commentable={isCommentable(row, column, true, canComment)}
                  tabStop={index === firstStop && column === "new"}
                  selected={isSelected(index, column)}
                />
              ) : (
                <EmptyCell key={column} column={column} />
              );
            })}
          </div>
          {(leftSection || rightSection) && (
            <div className="grid grid-cols-2">
              <div className="min-w-0">{leftSection}</div>
              <div className="min-w-0 border-l border-border">{rightSection}</div>
            </div>
          )}
        </Fragment>
      );
    }
    const cell = (right ?? left)!;
    const column = right ? "new" : "old";
    const leftSection = sectionFor("LEFT", left?.expanded ? undefined : left?.num);
    const rightSection = sectionFor("RIGHT", right?.expanded ? undefined : right?.num);
    return (
      <Fragment key={row.key}>
        <UnifiedRow
          index={index}
          kind={cell.line.kind}
          oldNum={left?.num}
          newNum={right?.num}
          tokens={tokensFor(cell, column)}
          rawText={cell.line.content}
          emphasis={words.get(cell.line)}
          commentable={isCommentable(row, column, false, canComment)}
          tabStop={index === firstStop}
          selected={isSelected(index, column)}
          wrap={wrap}
        />
        {(leftSection || rightSection) && (
          // Threads keep to the visible width while the code scrolls.
          <div className={cn(!wrap && "sticky left-0 w-[100cqi]")}>
            {leftSection}
            {rightSection}
          </div>
        )}
      </Fragment>
    );
  };

  return (
    <div className={cn("overflow-hidden bg-[var(--color-code-bg)]", className)}>
      {FileSection && <FileSection shown={shown} />}
      {hunks.length === 0 ? (
        <div className="flex flex-wrap items-center justify-center gap-2 px-4 py-6 text-center text-ui text-muted-foreground">
          {allHunks.length > 0 ? (
            <>
              Only whitespace changed.
              <Button size="xs" variant="outline" onClick={() => setShowWhitespace(true)}>
                Show changes
              </Button>
            </>
          ) : (
            "No content changes"
          )}
        </div>
      ) : (
        <div
          ref={rootRef}
          {...handlers}
          className={cn(
            "@container/diff text-code font-feature-settings-code",
            !wrap && "overflow-x-auto",
            // Drag-to-copy takes one side of a split diff, not both.
            "data-[copying=old]:[&_[data-half=new]]:select-none data-[copying=new]:[&_[data-half=old]]:select-none",
          )}
          style={
            {
              fontFamily: "var(--font-code)",
              "--line-number-width": `calc(${Math.max(digits, 3)}ch + 8px)`,
            } as React.CSSProperties
          }
        >
          <div className={cn(!wrap && "w-max min-w-full")}>
            {blocksOf(rows, visible, commented).map((block) => (
              // A new mode starts over, so only the blocks on screen are redrawn.
              <RowBlock
                key={`${mode}-${block.start}`}
                count={block.rows.length}
                force={block.commented}
              >
                {() => block.rows.map((row, i) => renderRow(row, block.start + i))}
              </RowBlock>
            ))}
          </div>
          {rows.length > visible && (
            <div className="sticky left-0 flex items-center justify-center gap-3 border-t border-border px-4 py-3 font-sans text-caption text-muted-foreground">
              <span>
                Showing {visible.toLocaleString("en-US")} of {rows.length.toLocaleString("en-US")}{" "}
                lines
              </span>
              <Button size="xs" variant="outline" onClick={() => setLimit(visible + MAX_ROWS)}>
                Show more lines
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
});

type Block = { start: number; rows: DiffRowModel[]; commented: boolean };

function blocksOf(rows: DiffRowModel[], visible: number, commented: ReadonlySet<string>): Block[] {
  const out: Block[] = [];
  for (let start = 0; start < visible && start < rows.length; start += BLOCK_ROWS) {
    const slice = rows.slice(start, Math.min(start + BLOCK_ROWS, visible));
    out.push({
      start,
      rows: slice,
      commented: commented.size > 0 && slice.some((r) => rowKeys(r).some((k) => commented.has(k))),
    });
  }
  return out;
}

/**
 * Holds the place of its rows until they near the screen, then keeps them.
 * Blocks with comments are drawn at once: comment navigation looks for them.
 */
function RowBlock({
  count,
  force,
  children,
}: {
  count: number;
  force: boolean;
  children: () => ReactNode;
}) {
  const [near, setNear] = useState(typeof IntersectionObserver === "undefined");
  const ref = useRef<HTMLDivElement>(null);
  const drawn = near || force;
  useEffect(() => {
    const el = ref.current;
    if (drawn || !el) return;
    const io = new IntersectionObserver(
      (entries) => entries.some((e) => e.isIntersecting) && setNear(true),
      { root: tabScrollContainer(el), rootMargin: "800px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [drawn]);
  // Once drawn it stays, even if its last comment goes.
  if (force && !near) setNear(true);
  return (
    <div ref={ref} style={drawn ? undefined : { height: count * ROW_HEIGHT }}>
      {drawn && children()}
    </div>
  );
}

// ── Exports for composition ─────────────────────────────────────────────────

export type { DiffHunk, DiffLine };
export { countChanges, parseUnifiedDiff };

// ── Picking lines to comment on ─────────────────────────────────────────────

type LineRow = Extract<DiffRowModel, { type: "line" }>;

function rowKeys(row: DiffRowModel): string[] {
  if (row.type !== "line") return [];
  return [
    row.left?.num != null ? lineKey("LEFT", row.left.num) : "",
    row.right?.num != null ? lineKey("RIGHT", row.right.num) : "",
  ];
}

/** The line a row stands for: in split its column, in unified the newer side. */
function cellAnchor(
  row: DiffRowModel | undefined,
  column: Column,
  split: boolean,
): { side: DiffSide; line: number } | null {
  if (row?.type !== "line") return null;
  const cell = split ? (column === "old" ? row.left : row.right) : (row.right ?? row.left);
  if (!cell || cell.expanded || cell.num == null) return null;
  return { side: cell === row.left ? "LEFT" : "RIGHT", line: cell.num };
}

function isCommentable(
  row: LineRow,
  column: Column,
  split: boolean,
  canComment: FileReview["canComment"],
): boolean {
  const at = canComment ? cellAnchor(row, column, split) : null;
  return !!at && canComment!(at.side, at.line);
}

/** The rows an anchor covers, to mark what the open composer is about. */
function rowsInAnchor(rows: DiffRowModel[], a: LineAnchor) {
  const find = (side: DiffSide, line: number) =>
    rows.findIndex(
      (r) =>
        r.type === "line" &&
        (side === "LEFT" ? r.left : r.right)?.num === line &&
        !(r.left ?? r.right)?.expanded,
    );
  const to = find(a.side, a.line);
  if (to < 0) return null;
  const from = a.startLine == null ? to : find(a.startSide ?? a.side, a.startLine);
  const column: Column = a.side === "LEFT" ? "old" : "new";
  return { from: from < 0 ? to : from, to, column };
}

/**
 * Line numbers as a comment control: press one to comment on it, drag or
 * shift-click for a range, or use the arrow keys (with shift to extend) and
 * Enter. A range stays within one hunk, which is all GitHub accepts.
 */
function useLinePicker({
  rows,
  split,
  canComment,
  onPick,
  rootRef,
}: {
  rows: DiffRowModel[];
  split: boolean;
  canComment: FileReview["canComment"];
  onPick: DiffReviewHooks["onAddComment"] | undefined;
  rootRef: React.RefObject<HTMLDivElement | null>;
}) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragging = useRef(false);
  /** Where the last comment was placed: shift-click extends from here. */
  const origin = useRef<{ index: number; column: Column } | null>(null);

  const usable = (index: number, column: Column) => {
    const row = rows[index];
    return row?.type === "line" && isCommentable(row, column, split, canComment);
  };
  const sameHunk = (a: number, b: number) => {
    const x = rows[a];
    const y = rows[b];
    return x?.type === "line" && y?.type === "line" && x.hunk >= 0 && x.hunk === y.hunk;
  };

  function finish({ from, to, column }: Drag, extend: boolean) {
    const top = rows[Math.min(from, to)];
    let first = cellAnchor(top, column, split);
    const last = cellAnchor(rows[Math.max(from, to)], column, split);
    setDrag(null);
    // Context has both numbers: count in the version the range ends in.
    if (last?.side === "LEFT" && top?.type === "line" && top.left?.num != null)
      first = { side: "LEFT", line: top.left.num };
    if (!first || !last || !onPick) return;
    const range = from !== to;
    onPick({ ...last, ...(range && { startSide: first.side, startLine: first.line }) }, { extend });
  }
  const finishRef = useRef(finish);
  finishRef.current = finish;
  const reachRef = useRef<(index: number, from: Drag) => boolean>(() => false);
  reachRef.current = (index, from) => sameHunk(index, from.from) && usable(index, from.column);

  const active = drag != null && dragging.current;
  const dragRef = useRef(drag);
  dragRef.current = drag;
  useEffect(() => {
    if (!active) return;
    const move = (e: PointerEvent) => {
      const row = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-diff-row]");
      if (!row || !rootRef.current?.contains(row)) return;
      const index = Number((row as HTMLElement).dataset.diffRow);
      const current = dragRef.current;
      if (current && index !== current.to && reachRef.current(index, current))
        setDrag({ ...current, to: index });
    };
    const up = () => {
      dragging.current = false;
      if (dragRef.current) finishRef.current(dragRef.current, false);
    };
    // A touch that turns into a scroll, or Escape: no comment was meant.
    const cancel = () => {
      dragging.current = false;
      setDrag(null);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") cancel();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key);
    };
  }, [active, rootRef]);

  function gutterAt(target: EventTarget) {
    const el = (target as Element).closest?.<HTMLElement>("[data-line-button]");
    const row = el?.closest<HTMLElement>("[data-diff-row]");
    if (!el || !row) return null;
    return {
      el,
      index: Number(row.dataset.diffRow),
      column: (el.dataset.lineButton as Column) ?? "new",
    };
  }

  const handlers = {
    onPointerDown(e: React.PointerEvent) {
      const half = (e.target as Element).closest?.<HTMLElement>("[data-half]");
      if (half) rootRef.current?.setAttribute("data-copying", half.dataset.half!);
      const at = e.button === 0 ? gutterAt(e.target) : null;
      if (!at) return;
      const start = origin.current;
      if (
        e.shiftKey &&
        start &&
        (!split || start.column === at.column) &&
        sameHunk(start.index, at.index)
      ) {
        e.preventDefault();
        finish({ from: start.index, to: at.index, column: at.column }, true);
        return;
      }
      origin.current = { index: at.index, column: at.column };
      dragging.current = true;
      setDrag({ from: at.index, to: at.index, column: at.column });
    },
    onFocus(e: React.FocusEvent) {
      const at = gutterAt(e.target);
      if (!at) return;
      // Tab comes back to the line last visited.
      for (const el of rootRef.current?.querySelectorAll('[data-line-button][tabindex="0"]') ?? [])
        el.setAttribute("tabindex", "-1");
      at.el.setAttribute("tabindex", "0");
    },
    onKeyDown(e: React.KeyboardEvent) {
      const at = gutterAt(e.target);
      if (!at || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        const range = drag ?? { from: at.index, to: at.index, column: at.column };
        origin.current = { index: range.from, column: at.column };
        finish(range, false);
        return;
      }
      if (e.key === "Escape" && drag) {
        e.stopPropagation();
        setDrag(null);
        return;
      }
      const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      let next = at.index + step;
      while (next >= 0 && next < rows.length && !usable(next, at.column)) next += step;
      const row = rootRef.current?.querySelector(`[data-diff-row="${next}"]`);
      const button =
        row?.querySelector<HTMLElement>(`[data-line-button="${at.column}"]`) ??
        row?.querySelector<HTMLElement>("[data-line-button]");
      if (!button) return;
      if (e.shiftKey) {
        const from = drag?.from ?? at.index;
        if (!sameHunk(from, next)) return;
        setDrag({ from, to: next, column: at.column });
      } else setDrag(null);
      button.focus();
      button.scrollIntoView({ block: "nearest" });
    },
  };
  return { drag, handlers: onPick ? handlers : { onPointerDown: handlers.onPointerDown } };
}

// ── Gap between hunks ───────────────────────────────────────────────────────

/** Stands for the lines a diff leaves out, with buttons that bring them in. */
const GapBar = memo(function GapBar({
  gap,
  hidden,
  header,
  showNumbers,
  loading,
  failed,
  onRetry,
  onExpand,
}: {
  gap: HunkGap;
  /** Lines still hidden; undefined while the file's length is unknown. */
  hidden: number | undefined;
  header: DiffHunk | undefined;
  showNumbers: boolean;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  onExpand: (gap: HunkGap, from: "above" | "below" | "all") => void;
}) {
  const whole = hidden !== undefined && hidden <= EXPAND_STEP;
  const all = hidden !== undefined && hidden <= EXPAND_ALL_MAX;
  return (
    <div className="border-y border-border bg-[var(--diff-hunk-bg)] first:border-t-0 last:border-b-0">
      <div className="sticky left-0 flex h-8 w-[100cqi] max-w-full items-center gap-1 px-1.5 text-muted-foreground">
        {gap.expandable && (
          <span className="flex shrink-0 items-center">
            {!whole && gap.hasAbove && (
              <GapButton label="Show lines below" onClick={() => onExpand(gap, "above")}>
                <ArrowDownToLine />
              </GapButton>
            )}
            {!whole && gap.hasBelow && (
              <GapButton label="Show lines above" onClick={() => onExpand(gap, "below")}>
                <ArrowUpToLine />
              </GapButton>
            )}
            {all && (
              <GapButton
                label={hidden === 1 ? "Show 1 hidden line" : `Show ${hidden} hidden lines`}
                onClick={() => onExpand(gap, "all")}
              >
                <UnfoldVertical />
              </GapButton>
            )}
          </span>
        )}
        {loading ? (
          <Loader2 className="ml-1 size-3.5 animate-spin" aria-label="Loading lines" />
        ) : failed && gap.expandable ? (
          <span role="alert" className="flex items-center gap-2 font-sans text-caption">
            Couldn't load more lines.
            <Button size="xs" variant="outline" onClick={onRetry}>
              Try again
            </Button>
          </span>
        ) : (
          header &&
          (showNumbers || header.header) && (
            <span className="min-w-0 truncate pl-1 font-mono text-caption">
              {showNumbers && (
                <span className="tabular-nums text-[var(--diff-hunk-fg)]">
                  @@ -{header.oldStart},{header.oldLines} +{header.newStart},{header.newLines} @@{" "}
                </span>
              )}
              {header.header}
            </span>
          )
        )}
      </div>
    </div>
  );
});

function GapButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button type="button" variant="ghost" size="icon-xs" aria-label={label} onClick={onClick}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

// ── Rows ────────────────────────────────────────────────────────────────────

const lineClass = (kind: DiffLine["kind"]) =>
  kind === "add"
    ? "diff-line-add"
    : kind === "del"
      ? "diff-line-del"
      : "border-l-[3px] border-transparent";

/** Important, because the tint has to beat the add/delete colors. */
const SELECTED =
  "bg-[color-mix(in_oklab,var(--diff-comment-border)_22%,var(--color-code-bg))]! [&_.diff-gutter]:bg-[color-mix(in_oklab,var(--diff-comment-border)_30%,var(--color-code-bg))]!";

/** The line number, which is also the control that comments on the line. */
function Gutter({
  column,
  commentable,
  tabStop,
  label,
  sticky,
  children,
}: {
  column: Column;
  commentable: boolean;
  tabStop: boolean;
  label: string;
  sticky?: boolean;
  children: ReactNode;
}) {
  const className = cn(
    "diff-gutter group/line relative flex shrink-0 select-none font-mono tabular-nums text-[var(--color-fg-faint)]",
    sticky && "sticky left-0 z-[1] bg-[var(--color-code-bg)]",
  );
  if (!commentable) {
    return (
      <span className={className}>
        {children}
        <span className="w-5" />
      </span>
    );
  }
  return (
    // biome-ignore lint/a11y/useSemanticElements: a real button would take the row's text selection and its own font
    <span
      role="button"
      tabIndex={tabStop ? 0 : -1}
      data-line-button={column}
      aria-label={label}
      className={cn(
        className,
        "cursor-pointer outline-none hover:text-foreground focus-visible:text-foreground",
      )}
    >
      {children}
      <span className="flex w-5 justify-center">
        <span
          aria-hidden
          className="mt-px flex size-[18px] items-center justify-center rounded-md bg-[var(--diff-comment-border)] text-white opacity-0 group-hover/row:opacity-100 group-focus-visible/line:opacity-100"
        >
          <Plus className="size-3" />
        </span>
      </span>
    </span>
  );
}

const NUMBER = "w-(--line-number-width) shrink-0 px-1 text-right";

const UnifiedRow = memo(function UnifiedRow({
  index,
  kind,
  oldNum,
  newNum,
  tokens,
  rawText,
  emphasis,
  commentable,
  tabStop,
  selected,
  wrap,
}: {
  index: number;
  kind: DiffLine["kind"];
  oldNum?: number;
  newNum?: number;
  tokens: CodeLineWithHtml;
  rawText: string;
  emphasis?: WordSegment[];
  commentable: boolean;
  tabStop: boolean;
  selected: boolean;
  wrap: boolean;
}) {
  return (
    <div
      data-diff-row={index}
      className={cn("group/row flex w-full items-stretch", lineClass(kind), selected && SELECTED)}
    >
      <Gutter
        column={newNum != null ? "new" : "old"}
        commentable={commentable}
        tabStop={tabStop}
        label={newNum != null ? `Comment on line ${newNum}` : `Comment on old line ${oldNum}`}
        sticky={!wrap}
      >
        <span className={cn(NUMBER, "hidden @min-[600px]/diff:block")}>{oldNum}</span>
        <span className={NUMBER}>
          {newNum ?? <span className="@min-[600px]/diff:hidden">{oldNum}</span>}
        </span>
      </Gutter>
      <span
        className={cn(
          "pr-3 pl-1",
          wrap ? "min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]" : "whitespace-pre",
        )}
      >
        <RenderedLine tokens={tokens} rawText={rawText} emphasis={emphasis} />
      </span>
    </div>
  );
});

const SplitCell = memo(function SplitCell({
  column,
  kind,
  num,
  tokens,
  rawText,
  emphasis,
  commentable,
  tabStop,
  selected,
}: {
  column: Column;
  kind: DiffLine["kind"];
  num?: number;
  tokens: CodeLineWithHtml;
  rawText: string;
  emphasis?: WordSegment[];
  commentable: boolean;
  tabStop: boolean;
  selected: boolean;
}) {
  return (
    <div
      data-half={column}
      className={cn(
        "group/row flex min-w-0 items-stretch",
        lineClass(kind),
        // The change bar takes the left border, so the divider is a shadow line.
        column === "new" && "shadow-[-1px_0_0_var(--color-border)]",
        selected && SELECTED,
      )}
    >
      <Gutter
        column={column}
        commentable={commentable}
        tabStop={tabStop}
        label={column === "new" ? `Comment on line ${num}` : `Comment on old line ${num}`}
      >
        <span className={NUMBER}>{num}</span>
      </Gutter>
      <span className="min-w-0 flex-1 whitespace-pre-wrap pr-3 pl-1 [overflow-wrap:anywhere]">
        <RenderedLine tokens={tokens} rawText={rawText} emphasis={emphasis} />
      </span>
    </div>
  );
});

/** The side of a split row with no line of its own. */
function EmptyCell({ column }: { column: Column }) {
  return (
    <div
      data-half={column}
      className={cn(
        "min-h-5 bg-[color-mix(in_oklab,var(--color-fg)_4%,var(--color-code-bg))]",
        column === "new" && "shadow-[-1px_0_0_var(--color-border)]",
      )}
    />
  );
}

/** Changed words of each paired delete/add line. */
function wordDiffs(hunks: DiffHunk[]): Map<DiffLine, WordSegment[]> {
  const out = new Map<DiffLine, WordSegment[]>();
  for (const hunk of hunks) {
    for (const [delIdx, addIdx] of computeLinePairs(hunk.lines)) {
      const del = hunk.lines[delIdx];
      const add = hunk.lines[addIdx];
      if (!del || !add) continue;
      if (Math.max(del.content.length, add.content.length) > MAX_WORD_DIFF_LENGTH) continue;
      const { oldSegments, newSegments } = wordDiff(del.content, add.content);
      out.set(del, oldSegments);
      out.set(add, newSegments);
    }
  }
  return out;
}

// ── Line renderer: Shiki tokens with optional word-level emphasis overlay ──

const RenderedLine = memo(function RenderedLine({
  tokens,
  rawText,
  emphasis,
}: {
  tokens: CodeLineWithHtml;
  rawText: string;
  emphasis?: WordSegment[];
}) {
  // Fast path: no emphasis → inject pre-built HTML string. This avoids
  // creating React elements per token (the #1 perf bottleneck for large
  // diffs). A 200-line file goes from ~1000 React elements to ~200.
  if (!emphasis || emphasis.length === 0) {
    // biome-ignore lint/security/noDangerouslySetInnerHtml: our own tokens, with their text escaped.
    return <span dangerouslySetInnerHTML={{ __html: tokens.html }} />;
  }

  // Emphasis path: walk tokens AND segments together, splitting tokens at
  // segment boundaries so we can add `.diff-word` to the exact changed ranges.
  const pieces = buildEmphasizedPieces(tokens.tokens, rawText, emphasis);
  return (
    <>
      {pieces.map((p, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a line's pieces are positional.
        <TokenSpan key={i} token={p.token} emphasis={p.emphasis} />
      ))}
    </>
  );
});

function TokenSpan({ token, emphasis }: { token: CodeToken; emphasis?: boolean }) {
  return (
    <span
      className={cn("code-token", emphasis && "diff-word")}
      style={{ color: token.color, ...fontStyleToCSS(token.fontStyle) }}
    >
      {token.content}
    </span>
  );
}

const EMPTY_STYLE: React.CSSProperties = {};
const FONT_STYLE_CACHE = new Map<number, React.CSSProperties>();

function fontStyleToCSS(fs: number | undefined): React.CSSProperties {
  if (!fs || fs <= 0) return EMPTY_STYLE;
  let cached = FONT_STYLE_CACHE.get(fs);
  if (cached) return cached;
  cached = {
    fontStyle: fs & FS_ITALIC ? "italic" : undefined,
    fontWeight: fs & FS_BOLD ? "bold" : undefined,
    textDecoration:
      [fs & FS_UNDERLINE ? "underline" : "", fs & FS_STRIKETHROUGH ? "line-through" : ""]
        .filter(Boolean)
        .join(" ") || undefined,
  };
  FONT_STYLE_CACHE.set(fs, cached);
  return cached;
}

// Split tokens at word-diff segment boundaries so we can apply `.diff-word`
// to the exact char ranges without losing syntax highlighting.
function buildEmphasizedPieces(
  tokens: CodeLine,
  rawText: string,
  segments: WordSegment[],
): Array<{ token: CodeToken; emphasis: boolean }> {
  // Build a flat list of "cut points" — every position where emphasis state changes
  const cuts = new Set<number>([0, rawText.length]);
  for (const s of segments) {
    if (s.kind === "changed") {
      cuts.add(s.start);
      cuts.add(s.end);
    }
  }

  const pieces: Array<{ token: CodeToken; emphasis: boolean }> = [];
  let charPos = 0;

  for (const token of tokens) {
    const tokStart = charPos;
    const tokEnd = charPos + token.content.length;

    // Collect cuts inside this token
    const localCuts = [...cuts].filter((c) => c > tokStart && c < tokEnd).sort((a, b) => a - b);
    const bounds = [tokStart, ...localCuts, tokEnd];

    for (let i = 0; i < bounds.length - 1; i++) {
      const segStart = bounds[i] ?? tokStart;
      const segEnd = bounds[i + 1] ?? tokEnd;
      const mid = (segStart + segEnd) / 2;
      const isEmphasis = segments.some(
        (s) => s.kind === "changed" && s.start <= mid && s.end >= mid,
      );
      pieces.push({
        token: {
          content: token.content.slice(segStart - tokStart, segEnd - tokStart),
          color: token.color,
          fontStyle: token.fontStyle,
        },
        emphasis: isEmphasis,
      });
    }

    charPos = tokEnd;
  }

  return pieces;
}

// ── Source assembly: collapse hunks into per-side virtual files ─────────────

export function buildSources(hunks: DiffHunk[]) {
  // The trick: Shiki is a stateful lexer (string literals, block comments span
  // lines), so tokenizing line-by-line gives wrong highlighting. We reconstruct
  // a virtual "old file" that contains only the old lines of each hunk (context
  // + dels), and a "new file" for the adds. We track where each source line
  // ended up so the renderer can look up tokens by the hunk-line's old/new num.
  const oldParts: string[] = [];
  const newParts: string[] = [];
  const oldLineMap = new Map<number, number>(); // old file line num → index in oldSource lines
  const newLineMap = new Map<number, number>();
  const oldChunkStarts: number[] = [];
  const newChunkStarts: number[] = [];

  for (const hunk of hunks) {
    const oldChunkStart = oldParts.length;
    const newChunkStart = newParts.length;

    for (const line of hunk.lines) {
      if (line.kind === "del" || line.kind === "context") {
        if (oldParts.length === oldChunkStart) oldChunkStarts.push(oldChunkStart);
        if (line.oldNum != null) oldLineMap.set(line.oldNum, oldParts.length);
        oldParts.push(line.content);
      }
      if (line.kind === "add" || line.kind === "context") {
        if (newParts.length === newChunkStart) newChunkStarts.push(newChunkStart);
        if (line.newNum != null) newLineMap.set(line.newNum, newParts.length);
        newParts.push(line.content);
      }
    }
  }

  return {
    oldSource: oldParts.join("\n"),
    newSource: newParts.join("\n"),
    oldLineMap,
    newLineMap,
    oldChunkStarts,
    newChunkStarts,
  };
}

function tokensForOld(
  line: DiffLine,
  oldTokens: CodeLineWithHtml[],
  map: Map<number, number>,
): CodeLineWithHtml {
  if (line.oldNum == null) return plainTokens(line.content);
  const idx = map.get(line.oldNum);
  if (idx == null) return plainTokens(line.content);
  return oldTokens[idx] ?? plainTokens(line.content);
}

function tokensForNew(
  line: DiffLine,
  newTokens: CodeLineWithHtml[],
  map: Map<number, number>,
): CodeLineWithHtml {
  if (line.newNum == null) return plainTokens(line.content);
  const idx = map.get(line.newNum);
  if (idx == null) return plainTokens(line.content);
  return newTokens[idx] ?? plainTokens(line.content);
}

function plainTokens(content: string): CodeLineWithHtml {
  return {
    tokens: [{ content }],
    html: content.replace(
      /[&<>"]/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c,
    ),
  };
}
