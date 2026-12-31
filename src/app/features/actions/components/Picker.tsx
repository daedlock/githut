import { Check, ChevronDown, X } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Button } from "@/app/components/ui/button";
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/app/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/app/components/ui/popover";
import { useDebouncedValue } from "@/app/hooks/useDebouncedValue";
import { useRefSearch } from "@/app/hooks/useRepoRefs";
import { cn } from "@/app/lib/cn";
import { describeError } from "@/app/lib/github/errors";

export type PickerOption = { value: string; label: string; icon?: ReactNode; hint?: string };

type Props = {
  id?: string;
  /** What is being chosen, in the singular: "Status". */
  label: string;
  value: string | undefined;
  options: PickerOption[];
  onChange: (value: string | undefined) => void;
  /** Offered at the top to undo the choice. Left out when there must be one. */
  anyLabel?: string;
  /** Lets a value be typed that isn't in the list. */
  custom?: (query: string) => string;
  mono?: boolean;
  /** Given when the options are searched for elsewhere. */
  query?: string;
  onQueryChange?: (query: string) => void;
  loading?: boolean;
  error?: unknown;
  invalid?: boolean;
  /** Form controls fill their row and keep the label outside. */
  field?: boolean;
  className?: string;
};

/** One choice from a searchable list, showing the choice on its button. */
export function Picker({
  id,
  label,
  value,
  options,
  onChange,
  anyLabel,
  custom,
  mono,
  query: outerQuery,
  onQueryChange,
  loading,
  error,
  invalid,
  field,
  className,
}: Props) {
  const [open, setOpen] = useState(false);
  const [innerQuery, setInnerQuery] = useState("");
  const query = outerQuery ?? innerQuery;
  const setQuery = onQueryChange ?? setInnerQuery;
  const q = query.trim();
  const found =
    outerQuery !== undefined || !q
      ? options
      : options.filter((o) => `${o.label} ${o.value}`.toLowerCase().includes(q.toLowerCase()));
  const chosen = options.find((o) => o.value === value);
  const shown = chosen?.label ?? value;
  const typed = custom && q && !found.some((o) => o.value === q) ? q : null;

  const pick = (next: string | undefined) => {
    setOpen(false);
    onChange(next);
  };
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setQuery("");
      }}
    >
      <PopoverTrigger asChild>
        <Button
          id={id}
          variant={field ? "outline" : "ghost"}
          size={field ? "default" : "sm"}
          aria-label={
            field ? undefined : value ? `${label}: ${shown}` : `Filter by ${label.toLowerCase()}`
          }
          aria-invalid={invalid || undefined}
          className={cn(
            field ? "w-full justify-between font-normal" : "max-w-56 min-w-0 shrink-0 font-normal",
            !field && !value && "text-muted-foreground",
            className,
          )}
        >
          {field ? null : value ? <span className="text-muted-foreground">{label}</span> : label}
          {field || value ? (
            <span className={cn("min-w-0 truncate", mono && "font-mono")}>
              {shown || <span className="text-muted-foreground">Choose</span>}
            </span>
          ) : null}
          <ChevronDown data-icon="inline-end" className="text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 max-w-[calc(100vw-2rem)] gap-0 p-0">
        <Command shouldFilter={false}>
          {options.length > 7 || custom || onQueryChange ? (
            <CommandInput
              value={query}
              onValueChange={setQuery}
              placeholder={`Find ${/^[aeiou]/i.test(label) ? "an" : "a"} ${label.toLowerCase()}`}
              className="text-ui"
            />
          ) : null}
          <CommandList className="max-h-75">
            {error ? (
              <p role="alert" className="px-4 py-4 text-ui text-muted-foreground">
                {describeError(error)}
              </p>
            ) : null}
            <CommandGroup>
              {anyLabel && value && !q ? (
                <CommandItem
                  value="any value"
                  onSelect={() => pick(undefined)}
                  className="h-8 gap-2 text-ui"
                >
                  <X className="text-muted-foreground" />
                  {anyLabel}
                </CommandItem>
              ) : null}
              {found.map((o) => (
                <CommandItem
                  key={o.value}
                  value={`option ${o.value}`}
                  onSelect={() => pick(o.value)}
                  className="min-h-8 gap-2 text-ui"
                >
                  {o.icon}
                  <span
                    className={cn("min-w-0 flex-1 truncate", mono && "font-mono")}
                    title={o.label}
                  >
                    {o.label}
                  </span>
                  {o.hint ? (
                    <span className="shrink-0 text-caption text-muted-foreground">{o.hint}</span>
                  ) : null}
                  <Check className={cn("shrink-0", o.value !== value && "opacity-0")} />
                </CommandItem>
              ))}
              {typed && custom ? (
                <CommandItem
                  value={`typed ${typed}`}
                  onSelect={() => pick(typed)}
                  className="min-h-8 text-ui"
                >
                  <span className="min-w-0 truncate">{custom(typed)}</span>
                </CommandItem>
              ) : null}
            </CommandGroup>
            {!found.length && !typed && !error ? (
              <p className="px-4 py-6 text-center text-ui text-muted-foreground">
                {loading ? "Loading…" : q ? `Nothing matches "${q}".` : "Nothing to choose from."}
              </p>
            ) : null}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/** Branches, plus any name typed: runs and caches outlive deleted branches. */
export function BranchPicker({
  owner,
  repo,
  value,
  onChange,
}: {
  owner: string;
  repo: string;
  value: string | undefined;
  onChange: (branch: string | undefined) => void;
}) {
  const [query, setQuery] = useState("");
  const search = useRefSearch(owner, repo, "branch", useDebouncedValue(query.trim(), 200));
  return (
    <Picker
      label="Branch"
      mono
      value={value}
      options={(search.data?.names ?? []).map((name) => ({ value: name, label: name }))}
      onChange={onChange}
      anyLabel="Any branch"
      custom={(name) => `Use "${name}"`}
      query={query}
      onQueryChange={setQuery}
      loading={search.isPending}
      error={search.error}
    />
  );
}
