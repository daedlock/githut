/**
 * The inline composer (docs/design/projects.md §5.6): a row being written.
 * ↵ creates and stays open, ⇧↵ creates and opens, Esc closes. `#…` or a pasted
 * GitHub URL switches to adding an existing issue or pull request.
 */
import { ChevronDown, FileText } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/app/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
} from "@/app/components/ui/command";
import { Input } from "@/app/components/ui/input";
import { Popover, PopoverAnchor, PopoverContent } from "@/app/components/ui/popover";
import { IssueStateIcon } from "@/app/features/issues/components/IssueStateIcon";
import { PrStateIcon } from "@/app/features/pulls/components/PrStatePill";
import { type PickerItem, SidebarPicker } from "@/app/features/pulls/components/SidebarPicker";
import { useDebouncedValue } from "@/app/hooks/useDebouncedValue";
import { cn } from "@/app/lib/cn";
import type { SearchHit } from "../data/api";
import { errorText } from "../data/errors";
import type { CreateDestination } from "../data/mutations";
import { useIssueSearch, useViewerRepos } from "../data/queries";

export type ComposerSubmit = { title: string; destination: CreateDestination; open: boolean };

const URL_RE = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/(?:issues|pull)\/(\d+)/;

export function Composer({
  lead,
  linkedRepos,
  destination,
  onDestination,
  onSubmit,
  onClose,
  caption,
  variant = "row",
  prioritySlot = false,
  idColumn = true,
}: {
  lead: ReactNode;
  linkedRepos: string[];
  destination: CreateDestination;
  onDestination: (d: CreateDestination) => void;
  onSubmit: (s: ComposerSubmit) => void;
  onClose: () => void;
  caption?: string;
  variant?: "row" | "card";
  /** Row variant: the list shows a Priority column, so keep its slot for alignment. */
  prioritySlot?: boolean;
  /** Row variant: the list shows an ID column for the destination to sit in. */
  idColumn?: boolean;
}) {
  const [title, setTitle] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);

  // Add existing: "#query" searches; a pasted URL resolves directly.
  const existingQuery = title.startsWith("#")
    ? title.slice(1).trim()
    : URL_RE.test(title.trim())
      ? title.trim()
      : null;
  const debounced = useDebouncedValue(existingQuery ?? "", 300);
  const q = useMemo(() => {
    if (!debounced) return "";
    const m = debounced.match(URL_RE);
    if (m) return `repo:${m[1]}/${m[2]} ${m[3]}`;
    const scope = linkedRepos.length
      ? linkedRepos.map((r) => `repo:${r}`).join(" ")
      : "involves:@me";
    return /^\d+$/.test(debounced) ? `${scope} ${debounced}` : `${scope} ${debounced} in:title`;
  }, [debounced, linkedRepos]);
  const search = useIssueSearch(q, existingQuery !== null);
  const [highlight, setHighlight] = useState<string>("");

  const repos = useViewerRepos();
  const destItems: PickerItem[] = useMemo(() => {
    const linked = linkedRepos.map((r) => ({
      id: `issue:${r}`,
      label: r,
      group: "Issue in linked repository",
    }));
    const others = (repos.data ?? [])
      .filter((r) => !linkedRepos.includes(r.nameWithOwner))
      .map((r) => ({
        id: `issue:${r.nameWithOwner}`,
        label: r.nameWithOwner,
        group: "Issue in repository",
      }));
    return [
      {
        id: "draft",
        label: "Draft",
        icon: <FileText className="size-3.5 text-(--color-fg-faint)" />,
      },
      ...linked,
      ...others,
    ];
  }, [linkedRepos, repos.data]);
  const destLabel =
    destination.kind === "draft"
      ? "Draft"
      : destination.kind === "issue"
        ? destination.repo.split("/")[1]
        : "Existing";

  const submit = (open: boolean) => {
    const t = title.trim();
    if (!t || existingQuery !== null) return;
    onSubmit({ title: t, destination, open });
    setTitle("");
  };
  const addExisting = (hit: SearchHit) => {
    onSubmit({
      title: hit.title,
      destination: { kind: "existing", contentId: hit.id },
      open: false,
    });
    setTitle("");
  };
  const hits = search.data ?? [];

  return (
    <div className={cn(variant === "row" ? "pb-1" : "")}>
      <Popover open={existingQuery !== null && existingQuery.length > 0}>
        <PopoverAnchor asChild>
          <div
            className={cn(
              "flex items-center gap-3 rounded-lg bg-muted",
              // Row: the same slots as ItemRow (priority, status, ID, title), so the
              // lead sits on the status column and the destination on the ID column.
              variant === "row"
                ? "h-10 pr-4 pl-10 @max-[480px]/canvas:gap-2 @max-[480px]/canvas:pr-3 @max-[480px]/canvas:pl-3"
                : "flex-col items-stretch gap-2 p-3",
            )}
          >
            {variant === "row" && prioritySlot && (
              <span aria-hidden className="-mx-1 size-6 shrink-0 @max-[480px]/canvas:hidden" />
            )}
            {variant === "row" && (
              <span className="-mx-1 flex size-6 shrink-0 items-center justify-center">{lead}</span>
            )}
            <Input
              ref={input}
              value={title}
              aria-label="New item title"
              placeholder="Title for a new item… (# to add an existing issue)"
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (existingQuery !== null && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
                  e.preventDefault();
                  const i = hits.findIndex((h) => h.id === highlight);
                  const next =
                    hits[
                      (i + (e.key === "ArrowDown" ? 1 : -1) + hits.length) %
                        Math.max(1, hits.length)
                    ];
                  if (next) setHighlight(next.id);
                  return;
                }
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (existingQuery !== null) {
                    const hit = hits.find((h) => h.id === highlight) ?? hits[0];
                    if (hit) addExisting(hit);
                  } else submit(e.shiftKey);
                }
                if (e.key === "Escape") {
                  e.preventDefault();
                  onClose();
                }
              }}
              className={cn(
                "h-8 flex-1 border-0 bg-transparent px-0 text-body font-[475] shadow-none",
                "placeholder:text-muted-foreground focus-visible:border-0 focus-visible:bg-transparent focus-visible:ring-0 dark:bg-transparent",
                variant === "row" && "order-last",
              )}
            />
            <div
              className={cn(
                "flex shrink-0 items-center gap-2",
                variant === "card" && "justify-between",
                variant === "row" && "contents",
              )}
            >
              <SidebarPicker
                title="Create as"
                ariaLabel="Create as"
                items={destItems}
                selectedIds={
                  new Set([destination.kind === "issue" ? `issue:${destination.repo}` : "draft"])
                }
                closeOnSelect
                loading={repos.isPending}
                align="end"
                onToggle={(id) =>
                  onDestination(
                    id === "draft" ? { kind: "draft" } : { kind: "issue", repo: id.slice(6) },
                  )
                }
                trigger={
                  <Button
                    variant="ghost"
                    size="xs"
                    className={cn(
                      "text-muted-foreground",
                      // Row: fills the ID column; pl-4 skips the state-glyph slot so the
                      // label starts where row IDs ("Draft", repo#n) start.
                      variant === "row" && !idColumn && "order-last shrink-0",
                      variant === "row" &&
                        idColumn &&
                        "w-(--id-w) shrink-0 justify-start pr-1 pl-4 @max-[480px]/canvas:order-last @max-[480px]/canvas:w-auto @max-[480px]/canvas:pl-2",
                    )}
                  >
                    <span className={cn("truncate", destination.kind === "issue" && "font-mono")}>
                      {destLabel}
                    </span>
                    <ChevronDown data-icon="inline-end" />
                  </Button>
                }
              />
              <span
                className={cn(
                  "hidden shrink-0 text-caption text-muted-foreground @lg/canvas:inline",
                  variant === "row" && "order-last",
                )}
              >
                {caption ?? "↵ create · ⇧↵ create and open"}
              </span>
            </div>
          </div>
        </PopoverAnchor>
        <PopoverContent
          align="start"
          sideOffset={4}
          className="w-(--radix-popover-trigger-width) max-w-xl p-1"
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          <Command shouldFilter={false} value={highlight} onValueChange={setHighlight}>
            <CommandList className="max-h-72">
              {search.isFetching && !hits.length ? (
                <div className="px-2 py-1.5 text-caption text-muted-foreground">Searching…</div>
              ) : search.isError ? (
                <div role="alert" className="px-2 py-1.5 text-caption text-destructive">
                  {errorText(search.error, "Couldn't search GitHub")}
                </div>
              ) : debounced !== existingQuery ? null : (
                <CommandEmpty>No matching issues or pull requests</CommandEmpty>
              )}
              <CommandGroup heading="Add existing">
                {hits.map((h) => (
                  <CommandItem
                    key={h.id}
                    value={h.id}
                    onSelect={() => addExisting(h)}
                    className="gap-2"
                  >
                    {h.type === "PullRequest" ? (
                      <PrStateIcon
                        size={3}
                        state={
                          h.state === "MERGED"
                            ? "merged"
                            : h.state === "CLOSED"
                              ? "closed"
                              : h.isDraft
                                ? "draft"
                                : "open"
                        }
                      />
                    ) : (
                      <IssueStateIcon
                        state={h.state === "OPEN" ? "open" : "closed"}
                        reason={h.stateReason}
                        className="size-3.5"
                      />
                    )}
                    <span className="shrink-0 font-mono text-caption text-muted-foreground">
                      {h.repository.split("/")[1]}#{h.number}
                    </span>
                    <span className="truncate text-ui">{h.title}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}
