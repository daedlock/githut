import { CalendarDays, FileSearch, User, X } from "lucide-react";
import { type ReactNode, useState } from "react";
import type { DateRange } from "react-day-picker";
import { Avatar } from "@/app/components/ui/avatar";
import { Button } from "@/app/components/ui/button";
import { Calendar } from "@/app/components/ui/calendar";
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/app/components/ui/command";
import { Input } from "@/app/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/app/components/ui/popover";
import type { CommitFilters } from "@/app/hooks/useRepoCommits";
import { useRepoContributors } from "@/app/hooks/useRepoContributors";

/** `YYYY-MM-DD` and a local date, without either passing through UTC. */
export function toDay(date: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

export function fromDay(day: string | undefined): Date | undefined {
  const m = day && /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : undefined;
}

export function dayRangeLabel(since: string | undefined, until: string | undefined): string {
  const format = (day: string) =>
    fromDay(day)?.toLocaleDateString(undefined, {
      day: "numeric",
      month: "short",
      year: "numeric",
    }) ?? day;
  if (since && until)
    return since === until ? format(since) : `${format(since)} – ${format(until)}`;
  if (since) return `Since ${format(since)}`;
  if (until) return `Until ${format(until)}`;
  return "Any date";
}

export function CommitFilterBar({
  owner,
  repo,
  filters,
  onChange,
}: {
  owner: string;
  repo: string;
  filters: CommitFilters;
  /** Only the fields that changed. */
  onChange: (next: CommitFilters) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <AuthorFilter owner={owner} repo={repo} value={filters.author} onChange={onChange} />
      <PathFilter value={filters.path} onChange={onChange} />
      <DateFilter since={filters.since} until={filters.until} onChange={onChange} />
    </div>
  );
}

function FilterButton({
  icon,
  label,
  active,
  onClear,
  open,
  onOpenChange,
  children,
  clearLabel,
}: {
  icon: ReactNode;
  label: string;
  active: boolean;
  clearLabel: string;
  onClear: () => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-center">
      <Popover open={open} onOpenChange={onOpenChange}>
        <PopoverTrigger asChild>
          <Button size="sm" variant={active ? "secondary" : "outline"} className="min-w-0">
            {icon}
            <span className="max-w-56 truncate">{label}</span>
          </Button>
        </PopoverTrigger>
        {children}
      </Popover>
      {active && (
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={clearLabel}
          title={clearLabel}
          onClick={onClear}
        >
          <X />
        </Button>
      )}
    </div>
  );
}

function AuthorFilter({
  owner,
  repo,
  value,
  onChange,
}: {
  owner: string;
  repo: string;
  value: string | undefined;
  onChange: (next: CommitFilters) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const { data: contributors } = useRepoContributors(owner, repo);
  const q = query.trim();
  const matches = (contributors ?? []).filter((c) =>
    c.login?.toLowerCase().includes(q.toLowerCase()),
  );
  const pick = (author: string) => {
    onChange({ author });
    setOpen(false);
    setQuery("");
  };
  return (
    <FilterButton
      icon={<User data-icon="inline-start" />}
      label={value ?? "Author"}
      active={!!value}
      clearLabel="Clear author"
      onClear={() => onChange({ author: undefined })}
      open={open}
      onOpenChange={setOpen}
    >
      <PopoverContent align="start" className="w-64 p-0">
        <Command shouldFilter={false}>
          <CommandInput value={query} onValueChange={setQuery} placeholder="Username or email" />
          <CommandList>
            <CommandGroup>
              {matches.map((c) => (
                <CommandItem key={c.login} value={c.login} onSelect={() => pick(c.login ?? "")}>
                  <Avatar login={c.login ?? ""} avatarUrl={c.avatar_url} size="sm" />
                  <span className="truncate">{c.login}</span>
                </CommandItem>
              ))}
              {/* The list holds the top contributors; anyone else can be typed. */}
              {q && !matches.some((c) => c.login?.toLowerCase() === q.toLowerCase()) && (
                <CommandItem value={`typed:${q}`} onSelect={() => pick(q)}>
                  <User />
                  <span className="truncate">Commits by {q}</span>
                </CommandItem>
              )}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </FilterButton>
  );
}

function PathFilter({
  value,
  onChange,
}: {
  value: string | undefined;
  onChange: (next: CommitFilters) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <FilterButton
      icon={<FileSearch data-icon="inline-start" />}
      label={value ?? "Path"}
      active={!!value}
      clearLabel="Clear path"
      onClear={() => onChange({ path: undefined })}
      open={open}
      onOpenChange={setOpen}
    >
      <PopoverContent align="start" className="w-80 max-w-[calc(100vw-2rem)]">
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const path = String(new FormData(e.currentTarget).get("path") ?? "")
              .trim()
              .replace(/^\/+|\/+$/g, "");
            onChange({ path: path || undefined });
            setOpen(false);
          }}
        >
          <Input
            name="path"
            defaultValue={value}
            placeholder="src/app"
            aria-label="File or folder path"
            autoComplete="off"
            className="font-mono text-ui"
          />
          <Button type="submit" size="sm">
            Apply
          </Button>
        </form>
      </PopoverContent>
    </FilterButton>
  );
}

function DateFilter({
  since,
  until,
  onChange,
}: {
  since: string | undefined;
  until: string | undefined;
  onChange: (next: CommitFilters) => void;
}) {
  const [open, setOpen] = useState(false);
  const selected: DateRange | undefined =
    since || until ? { from: fromDay(since), to: fromDay(until) } : undefined;
  return (
    <FilterButton
      icon={<CalendarDays data-icon="inline-start" />}
      label={dayRangeLabel(since, until)}
      active={!!(since || until)}
      clearLabel="Clear dates"
      onClear={() => onChange({ since: undefined, until: undefined })}
      open={open}
      onOpenChange={setOpen}
    >
      <PopoverContent align="start" className="w-auto p-0">
        <Calendar
          mode="range"
          selected={selected}
          defaultMonth={fromDay(until ?? since)}
          disabled={{ after: new Date() }}
          onSelect={(range) =>
            onChange({
              since: range?.from && toDay(range.from),
              until: range?.to && toDay(range.to),
            })
          }
        />
      </PopoverContent>
    </FilterButton>
  );
}
