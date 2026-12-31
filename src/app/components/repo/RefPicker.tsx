import { Check, ChevronsUpDown, GitBranch, GitCommitHorizontal, Tag } from "lucide-react";
import { useState } from "react";
import { Button } from "@/app/components/ui/button";
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/app/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/app/components/ui/popover";
import { Tabs, TabsList, TabsTrigger } from "@/app/components/ui/tabs";
import { useDebouncedValue } from "@/app/hooks/useDebouncedValue";
import { type RefKind, useRefSearch } from "@/app/hooks/useRepoRefs";
import { cn } from "@/app/lib/cn";
import { isCommitShaRef } from "@/app/lib/fileHistorySearch";
import { describeError } from "@/app/lib/github/errors";

const PLURAL: Record<RefKind, string> = { branch: "branches", tag: "tags" };

/** The one branch and tag picker. GitHub does the searching, so every ref is reachable. */
export function RefPicker({
  owner,
  repo,
  value,
  defaultBranch,
  kinds = ["branch", "tag"],
  onChange,
  className,
}: {
  owner: string;
  repo: string;
  value: string | undefined;
  defaultBranch: string | undefined;
  kinds?: RefKind[];
  onChange: (ref: string, kind: RefKind) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<RefKind>("branch");
  const selected = value ?? defaultBranch;
  const pinned = !!selected && isCommitShaRef(selected);
  const Icon = pinned ? GitCommitHorizontal : GitBranch;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className={cn("min-w-0 max-w-56 justify-between font-mono", className)}
          aria-label={`Switch ${kinds.length > 1 ? "branch or tag" : kinds[0]}, now ${selected ?? "loading"}`}
        >
          <Icon data-icon="inline-start" />
          <span className="min-w-0 truncate">
            {pinned ? selected.slice(0, 7) : (selected ?? "Branch")}
          </span>
          <ChevronsUpDown data-icon="inline-end" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 gap-0 p-0">
        {kinds.length > 1 && (
          <Tabs value={kind} onValueChange={(next) => setKind(next as RefKind)}>
            <TabsList variant="line" className="h-9 w-full border-b border-border px-2">
              <TabsTrigger value="branch">Branches</TabsTrigger>
              <TabsTrigger value="tag">Tags</TabsTrigger>
            </TabsList>
          </Tabs>
        )}
        <RefList
          key={kind}
          owner={owner}
          repo={repo}
          kind={kind}
          selected={selected}
          defaultBranch={defaultBranch}
          onPick={(ref) => {
            setOpen(false);
            onChange(ref, kind);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

function RefList({
  owner,
  repo,
  kind,
  selected,
  defaultBranch,
  onPick,
}: {
  owner: string;
  repo: string;
  kind: RefKind;
  selected: string | undefined;
  defaultBranch: string | undefined;
  onPick: (ref: string) => void;
}) {
  const [input, setInput] = useState("");
  const query = useDebouncedValue(input.trim(), 200);
  const { data, error, isPending, refetch } = useRefSearch(owner, repo, kind, query);

  const found = data?.names ?? [];
  // The default branch leads the unfiltered list even when it sorts past the first page.
  const names =
    kind === "branch" && !query && defaultBranch
      ? [defaultBranch, ...found.filter((name) => name !== defaultBranch)]
      : found;
  const hidden = (data?.total ?? 0) - found.length;
  const RowIcon = kind === "branch" ? GitBranch : Tag;

  return (
    <Command shouldFilter={false}>
      <CommandInput
        value={input}
        onValueChange={setInput}
        placeholder={`Find a ${kind}`}
        className="text-ui"
      />
      <CommandList className="max-h-75">
        {error ? (
          <div className="flex flex-col items-center gap-2 px-4 py-6 text-center text-ui text-muted-foreground">
            {describeError(error)}
            <Button size="xs" variant="secondary" onClick={() => void refetch()}>
              Try again
            </Button>
          </div>
        ) : isPending && !names.length ? (
          <p className="py-6 text-center text-ui text-muted-foreground">Loading {PLURAL[kind]}…</p>
        ) : !names.length ? (
          <p className="py-6 text-center text-ui text-muted-foreground">
            {query ? `No ${PLURAL[kind]} match "${query}".` : `No ${PLURAL[kind]} yet.`}
          </p>
        ) : (
          <CommandGroup>
            {names.map((name) => (
              <CommandItem
                key={name}
                value={name}
                onSelect={() => onPick(name)}
                className="h-8 gap-2 text-ui"
              >
                <RowIcon className="text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate font-mono" title={name}>
                  {name}
                </span>
                {kind === "branch" && name === defaultBranch && (
                  <span className="shrink-0 text-caption text-muted-foreground">Default</span>
                )}
                <Check className={cn("shrink-0", name !== selected && "opacity-0")} />
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {hidden > 0 && (
          <p className="border-t border-border px-3 py-2 text-caption text-muted-foreground">
            {hidden.toLocaleString()} more. Type to narrow the list.
          </p>
        )}
      </CommandList>
    </Command>
  );
}
