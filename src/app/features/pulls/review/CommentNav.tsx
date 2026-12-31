import { ChevronDown, ChevronUp, MessageSquare } from "lucide-react";
import { type RefObject, useMemo, useRef, useState } from "react";
import { holdInView } from "@/app/components/code/holdInView";
import { Button } from "@/app/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu";
import type { PendingComment } from "@/app/features/pulls/stores/review";
import { useKeybindings } from "@/app/hooks/useKeybindings";
import type { ReviewThread } from "./threads";

type Stop = { id: number; path: string; line: number; resolved: boolean };

/** Every thread and pending comment in the order the page shows them. */
export function threadStops(
  paths: string[],
  threads: ReadonlyMap<string, ReviewThread[]>,
  pending: PendingComment[],
  isResolved: (rootId: number) => boolean,
): Stop[] {
  const byPath = new Map<string, Stop[]>();
  const add = (stop: Stop) => byPath.set(stop.path, [...(byPath.get(stop.path) ?? []), stop]);
  for (const [path, list] of threads) {
    for (const t of list) {
      // Anything without a line on the new diff is listed above the first one.
      const line = t.anchor.kind === "line" ? t.anchor.line : 0;
      add({ id: t.root.id, path, line, resolved: isResolved(t.root.id) });
    }
  }
  for (const c of pending)
    add({ id: c.id, path: c.path, line: c.stale ? 0 : c.line, resolved: false });
  const known = new Set(paths);
  // Threads on files no longer in the diff come first, as on the page.
  const order = [...[...byPath.keys()].filter((p) => !known.has(p)), ...paths];
  return order.flatMap((p) => (byPath.get(p) ?? []).sort((a, b) => a.line - b.line));
}

/** Step through the threads of this page, opening files as needed. */
export function CommentNav({
  stops,
  container,
  reveal,
}: {
  stops: Stop[];
  container: RefObject<HTMLElement | null>;
  reveal: (path: string) => void;
}) {
  const [show, setShow] = useState<"all" | "unresolved">("all");
  const [current, setCurrent] = useState<number | null>(null);
  const list = useMemo(
    () => (show === "all" ? stops : stops.filter((s) => !s.resolved)),
    [stops, show],
  );
  const jump = useRef(0);
  const index = list.findIndex((s) => s.id === current);

  function go(by: 1 | -1) {
    if (list.length === 0) return;
    const next =
      index < 0 ? (by === 1 ? 0 : list.length - 1) : (index + by + list.length) % list.length;
    const stop = list[next]!;
    setCurrent(stop.id);
    const find = () =>
      container.current?.querySelector<HTMLElement>(`[data-review-thread="${stop.id}"]`);
    const land = (el: HTMLElement) => {
      holdInView(el, "center");
      el.focus({ preventScroll: true });
    };
    const token = ++jump.current;
    const el = find();
    if (el) {
      land(el);
      return;
    }
    // The file is folded or not drawn yet. Its diff appears within a few frames.
    reveal(stop.path);
    const deadline = performance.now() + 3000;
    const wait = () => {
      if (jump.current !== token) return;
      const found = find();
      if (found) land(found);
      else if (performance.now() < deadline) requestAnimationFrame(wait);
    };
    requestAnimationFrame(wait);
  }
  useKeybindings({ n: () => go(1), p: () => go(-1) });

  const unresolved = stops.filter((s) => !s.resolved).length;
  if (stops.length === 0) return null;
  return (
    <div className="flex shrink-0 items-center">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="xs"
            className="text-muted-foreground tabular-nums"
            aria-label={`Comment threads: ${index >= 0 ? `${index + 1} of ` : ""}${list.length}`}
            title="Comment threads"
          >
            <MessageSquare data-icon="inline-start" />
            {index >= 0 ? `${index + 1}/${list.length}` : list.length}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuRadioGroup
            value={show}
            onValueChange={(v) => {
              setShow(v as typeof show);
              setCurrent(null);
            }}
          >
            <DropdownMenuRadioItem value="all">All threads ({stops.length})</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="unresolved">
              Unresolved ({unresolved})
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <Button
        variant="ghost"
        size="icon-xs"
        className="text-muted-foreground"
        onClick={() => go(-1)}
        disabled={list.length === 0}
        aria-label="Previous thread"
        title="Previous thread (p)"
        aria-keyshortcuts="p"
      >
        <ChevronUp />
      </Button>
      <Button
        variant="ghost"
        size="icon-xs"
        className="text-muted-foreground"
        onClick={() => go(1)}
        disabled={list.length === 0}
        aria-label="Next thread"
        title="Next thread (n)"
        aria-keyshortcuts="n"
      >
        <ChevronDown />
      </Button>
    </div>
  );
}
