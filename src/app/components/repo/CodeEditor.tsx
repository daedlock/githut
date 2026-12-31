import { useQuery } from "@tanstack/react-query";
import { useVirtualizer } from "@tanstack/react-virtual";
import { type KeyboardEvent, useMemo, useRef, useState } from "react";
import { lineColumns } from "@/app/components/code/CodeView";
import type { CodeLineWithHtml } from "@/app/components/code/types";
import { codeTokensQueryOptions } from "@/app/components/code/useCodeTokens";
import { currentIndent, indentEdit, indentUnit } from "@/app/components/repo/editorText";
import { useDebouncedValue } from "@/app/hooks/useDebouncedValue";
import { cn } from "@/app/lib/cn";

const LINE_H = 20;
/** Tokenizing runs again after each pause in typing, so it stops sooner than in the viewer. */
const HIGHLIGHT_CHARS = 200_000;
/** Room under the last line, so it isn't typed against the edge. */
const TAIL = 160;

/**
 * A textarea with its text drawn by the highlighted lines behind it. The
 * browser keeps doing the editing (undo, spelling, input methods, screen
 * readers); only the colours are ours.
 */
export function CodeEditor({
  value,
  onChange,
  lang,
  label,
  autoFocus,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  lang: string;
  label: string;
  autoFocus?: boolean;
  className?: string;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const lines = useMemo(() => value.split("\n"), [value]);
  const columns = useMemo(
    () => lines.reduce((longest, line) => Math.max(longest, lineColumns(line)), 0),
    [lines],
  );
  const unit = useMemo(() => indentUnit(value), [value]);
  const tokensByLine = useLineTokens(value, lang);
  // Escape lets the next Tab leave the editor, for people without a mouse.
  const [tabLeaves, setTabLeaves] = useState(false);

  const virtualizer = useVirtualizer({
    count: lines.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => LINE_H,
    overscan: 20,
  });
  const gutter = `calc(${Math.max(String(lines.length).length, 2)}ch + 2.25rem)`;

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    const area = event.currentTarget;
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      setTabLeaves(true);
      event.stopPropagation();
      return;
    }
    if (event.key === "Tab" && !tabLeaves && !event.ctrlKey && !event.altKey && !event.metaKey) {
      event.preventDefault();
      const { selectionStart, selectionEnd } = area;
      const edit = indentEdit(value, selectionStart, selectionEnd, unit, event.shiftKey);
      if (!edit) return;
      area.setSelectionRange(edit.from, edit.to);
      insert(edit.insert);
      area.setSelectionRange(edit.start, edit.end);
      return;
    }
    if (event.key === "Enter" && !event.shiftKey && !event.ctrlKey && !event.metaKey) {
      const indent = currentIndent(value, area.selectionStart);
      if (!indent) return;
      event.preventDefault();
      insert(`\n${indent}`);
    }
    if (event.key !== "Tab" && event.key !== "Shift") setTabLeaves(false);
  }

  return (
    <div
      ref={scrollRef}
      className={cn("overflow-auto bg-[var(--color-code-bg)] text-code", className)}
      style={{ fontFamily: "var(--font-code)", scrollPaddingLeft: gutter }}
    >
      <div
        className="relative min-h-full"
        style={{
          height: lines.length * LINE_H + TAIL,
          minWidth: "100%",
          width: `calc(${gutter} + ${columns + 4}ch)`,
        }}
      >
        <div aria-hidden className="pointer-events-none">
          {virtualizer.getVirtualItems().map((item) => (
            <div
              key={item.key}
              className="absolute inset-x-0 flex whitespace-pre"
              style={{ top: item.start, height: LINE_H, lineHeight: `${LINE_H}px` }}
            >
              <span
                className="sticky left-0 z-10 shrink-0 bg-[var(--color-code-bg)] pr-5 text-right text-muted-foreground tabular-nums select-none"
                style={{ width: gutter }}
              >
                {item.index + 1}
              </span>
              <Line text={lines[item.index] ?? ""} tokens={tokensByLine(item.index, lines)} />
            </div>
          ))}
        </div>
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          onBlur={() => setTabLeaves(false)}
          aria-label={label}
          aria-description="Tab indents. Press Escape, then Tab, to leave the editor."
          // biome-ignore lint/a11y/noAutofocus: the page is opened to type here.
          autoFocus={autoFocus}
          wrap="off"
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          className="absolute top-0 right-0 bottom-0 m-0 block resize-none overflow-hidden border-0 bg-transparent p-0 whitespace-pre text-transparent caret-foreground outline-none selection:bg-primary/25 selection:text-transparent"
          style={{
            left: gutter,
            // A textarea has a width of its own; "right" alone doesn't stretch it.
            width: `calc(100% - ${gutter})`,
            height: "100%",
            font: "inherit",
            lineHeight: `${LINE_H}px`,
            letterSpacing: "inherit",
            tabSize: "inherit",
          }}
        />
      </div>
    </div>
  );
}

/** Goes through the browser's own editing, so undo covers it and `onChange` fires. */
function insert(text: string) {
  document.execCommand("insertText", false, text);
}

function Line({ text, tokens }: { text: string; tokens: CodeLineWithHtml | undefined }) {
  if (!tokens) return <span>{text}</span>;
  // biome-ignore lint/security/noDangerouslySetInnerHtml: HTML is generated by our trusted Shiki pipeline.
  return <span dangerouslySetInnerHTML={{ __html: tokens.html }} />;
}

/**
 * Colours for the text as of the last pause in typing. A line that hasn't
 * changed since keeps its colours even if lines above it moved it.
 */
function useLineTokens(value: string, lang: string) {
  const settled = useDebouncedValue(value, 200);
  const enabled = settled.length <= HIGHLIGHT_CHARS;
  const { data } = useQuery({
    ...useMemo(() => {
      const { placeholderData: _, ...options } = codeTokensQueryOptions(
        enabled ? settled : "",
        lang,
      );
      return options;
    }, [settled, lang, enabled]),
    enabled,
    // Every pause makes an entry; none is worth keeping.
    gcTime: 1_000,
    placeholderData: (previous) => previous,
  });
  return useMemo(() => {
    const byText = new Map<string, CodeLineWithHtml>();
    const texts = (enabled ? data : undefined)?.map((line) => {
      const text = line.tokens.map((token) => token.content).join("");
      byText.set(text, line);
      return text;
    });
    return (index: number, lines: string[]): CodeLineWithHtml | undefined => {
      const text = lines[index] ?? "";
      if (texts?.[index] === text) return data?.[index];
      return byText.get(text);
    };
  }, [data, enabled]);
}
