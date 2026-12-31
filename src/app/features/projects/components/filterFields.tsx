/**
 * Project filter fields for the shared filter bar (ui/filter-bar). Pill field
 * ids are GitHub filter qualifiers, so pills and the view's filter string
 * round-trip (model/filter.ts).
 */
import {
  CalendarClock,
  CircleDashed,
  CircleDot,
  Code2,
  FolderGit2,
  Milestone,
  Shapes,
  Tag,
  Type,
  User,
} from "lucide-react";
import { type ComponentType, type ReactNode, type SVGProps, useState } from "react";
import { Avatar } from "@/app/components/ui/avatar";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/app/components/ui/command";
import type { FilterFieldDef, FilterValuePickerProps } from "@/app/components/ui/filter-bar";
import { cn } from "@/app/lib/cn";
import type { Field, Item } from "../data/types";
import { parseFilter, qualifier, quote, RAW, splitValues, supported } from "../model/filter";
import type { ProjectSchema } from "../model/schema";
import { fieldIcon, OptionGlyph } from "./fields";

type Choice = { value: string; label: string; icon?: ReactNode };
type Icon = ComponentType<SVGProps<SVGSVGElement>>;

/** `custom` turns typed text into a value of its own ("<=@today", "copilot*"). */
function makePicker(
  choices: Choice[],
  placeholder: string,
  custom?: (typed: string) => Choice | null,
): ComponentType<FilterValuePickerProps> {
  return function ValuePicker({ value, onSelect }) {
    const [query, setQuery] = useState("");
    const q = query.trim().toLowerCase();
    const list = q ? choices.filter((c) => c.label.toLowerCase().includes(q)) : choices;
    const typed = q && custom ? custom(query.trim()) : null;
    const row = (c: Choice) => (
      <CommandItem
        key={c.value}
        value={c.value}
        onSelect={() => onSelect(c.value)}
        className="gap-2"
      >
        <span
          aria-hidden
          className={cn("inline-block w-3", value === c.value ? "text-foreground" : "opacity-0")}
        >
          ✓
        </span>
        {c.icon}
        <span className="truncate">{c.label}</span>
      </CommandItem>
    );
    return (
      <Command shouldFilter={false}>
        <CommandInput
          value={query}
          onValueChange={setQuery}
          placeholder={placeholder}
          className="text-ui"
        />
        <CommandList>
          {!typed && <CommandEmpty>No matches.</CommandEmpty>}
          <CommandGroup>
            {list.map(row)}
            {typed && !list.some((c) => c.value === typed.value) && row(typed)}
          </CommandGroup>
        </CommandList>
      </Command>
    );
  };
}

const DATES: Choice[] = [
  { value: "<@today", label: "Before today" },
  { value: "@today", label: "Today" },
  { value: "@today..@today+7d", label: "Next 7 days" },
  { value: "@today..@today+30d", label: "Next 30 days" },
  { value: "@today-7d..@today", label: "Last 7 days" },
  { value: "@today-30d..@today", label: "Last 30 days" },
];
const PAST: Choice[] = [
  { value: ">=@today-1d", label: "Since yesterday" },
  { value: ">=@today-7d", label: "In the last 7 days" },
  { value: ">=@today-30d", label: "In the last 30 days" },
  { value: "<@today-30d", label: "More than 30 days ago" },
];

/** One pill editor per qualifier; the last ones only render what a saved filter already has. */
export function buildProjectFilterFields(schema: ProjectSchema, items: Item[]) {
  const menu: FilterFieldDef[] = [];
  const add = (
    id: string,
    label: string,
    icon: unknown,
    choices: Choice[],
    opts: { custom?: (typed: string) => Choice | null; mono?: boolean; to?: FilterFieldDef[] } = {},
  ) => {
    const byValue = new Map(choices.map((c) => [c.value.toLowerCase(), c]));
    // An unquoted comma would split one name into two values.
    const picks = choices.map((c) => (c.value.includes(",") ? { ...c, value: quote(c.value) } : c));
    (opts.to ?? menu).push({
      id,
      label,
      icon: icon as Icon,
      ValuePicker: makePicker(picks, `Filter by ${label.toLowerCase()}…`, opts.custom),
      renderValue: (raw) => {
        const whole = byValue.get(raw.toLowerCase());
        const parts = whole ? [raw] : splitValues(raw);
        return (
          <span className="flex min-w-0 items-center gap-1">
            {parts.map((v, n) => {
              const c = byValue.get(v.toLowerCase());
              return (
                <span key={v} className="flex min-w-0 items-center gap-1">
                  {n > 0 && <span className="text-fg-subtle">or</span>}
                  {c?.icon}
                  <span className={cn("truncate", !c && opts.mono && "font-mono")}>
                    {c?.label ?? v}
                  </span>
                </span>
              );
            })}
          </span>
        );
      },
    });
  };
  /** Accept typed syntax only if it means something for this field. */
  const typed =
    (key: string) =>
    (value: string): Choice | null => {
      const [term] = parseFilter(`${key}:"${value.replace(/"/g, "")}"`);
      return term && supported(schema, term) ? { value, label: value } : null;
    };

  const forField = (f: Field) => {
    const key = qualifier(f.name);
    const icon = f.id === schema.status?.id ? CircleDot : fieldIcon(f);
    switch (f.dataType) {
      case "SINGLE_SELECT":
      case "MULTI_SELECT":
        return add(
          key,
          f.name,
          icon,
          (f.options ?? []).map((o) => ({
            value: o.name,
            label: o.name,
            icon: <OptionGlyph schema={schema} field={f} optionId={o.id} />,
          })),
        );
      case "ITERATION":
        return add(
          key,
          f.name,
          icon,
          [
            { value: "@current", label: "Current" },
            { value: "@next", label: "Next" },
            { value: "@previous", label: "Previous" },
            ...[
              ...(f.configuration?.iterations ?? []),
              ...(f.configuration?.completedIterations ?? []),
            ].map((it) => ({ value: it.title, label: it.title })),
          ],
          { custom: typed(key), mono: true },
        );
      case "DATE":
        return add(key, f.name, icon, DATES, { custom: typed(key), mono: true });
      default:
        return add(key, f.name, icon, [], { custom: typed(key), mono: f.dataType === "NUMBER" });
    }
  };
  for (const f of schema.custom) forField(f);

  const people = new Map<string, string>();
  const labels = new Map<string, string>();
  const repos = new Set<string>();
  const milestones = new Set<string>();
  for (const { content: c } of items) {
    for (const a of c.assignees) people.set(a.login, a.avatarUrl);
    for (const l of c.labels) labels.set(l.name, l.color);
    if (c.repository) repos.add(c.repository.nameWithOwner);
    if (c.milestone) milestones.add(c.milestone.title);
  }
  const plain = (values: Iterable<string>): Choice[] =>
    [...values].sort((a, b) => a.localeCompare(b)).map((v) => ({ value: v, label: v }));
  add(
    "assignee",
    "Assignee",
    User,
    [
      { value: "@me", label: "Me" },
      ...plain(people.keys()).map((c) => ({
        ...c,
        icon: <Avatar login={c.value} avatarUrl={people.get(c.value)!} size="xs" />,
      })),
    ],
    { custom: typed("assignee"), mono: true },
  );
  add(
    "label",
    "Label",
    Tag,
    plain(labels.keys()).map((c) => ({
      ...c,
      icon: (
        <span
          aria-hidden
          className="size-2 shrink-0 rounded-full"
          style={{ backgroundColor: `#${labels.get(c.value)}` }}
        />
      ),
    })),
    { custom: typed("label") },
  );
  if (repos.size > 1) add("repo", "Repository", FolderGit2, plain(repos), { mono: true });
  if (milestones.size) add("milestone", "Milestone", Milestone, plain(milestones));
  add("is", "State or type", Shapes, [
    { value: "open", label: "Open" },
    { value: "closed", label: "Closed" },
    { value: "merged", label: "Merged" },
    { value: "issue", label: "Issue" },
    { value: "pr", label: "Pull request" },
    { value: "draft", label: "Draft" },
  ]);
  add("title", "Title", Type, [], {
    custom: (v) => {
      const value = v.includes("*") ? v : `*${v}*`;
      return { value, label: `Contains “${v.replace(/\*/g, "")}”` };
    },
  });
  add("updated", "Updated", CalendarClock, PAST, { custom: typed("updated"), mono: true });
  const presence: Choice[] = [
    { value: "assignee", label: "Assignee" },
    { value: "label", label: "Label" },
    { value: "milestone", label: "Milestone" },
    ...schema.custom.map((f) => ({ value: qualifier(f.name), label: f.name })),
  ];
  add("no", "Empty", CircleDashed, presence);

  const all = [...menu];
  add("has", "Not empty", CircleDashed, presence, { to: all });
  if (repos.size <= 1) add("repo", "Repository", FolderGit2, plain(repos), { mono: true, to: all });
  if (!milestones.size) add("milestone", "Milestone", Milestone, [], { to: all });
  add(
    "reason",
    "Close reason",
    CircleDot,
    [
      { value: "completed", label: "Completed" },
      { value: "not planned", label: "Not planned" },
      { value: "duplicate", label: "Duplicate" },
    ],
    { to: all },
  );
  add("created", "Added", CalendarClock, PAST, { custom: typed("created"), mono: true, to: all });
  all.push({
    id: RAW,
    label: "Filter",
    icon: Code2 as Icon,
    negatable: false,
    ValuePicker: makePicker([], "GitHub filter syntax…", (v) => ({ value: v, label: v })),
    renderValue: (v) => <span className="font-mono">{v}</span>,
  });
  return {
    /** What the filter menu offers. */
    menu,
    /** Everything a pill can be, including terms only a saved filter would have. */
    all,
    known: new Set(all.map((f) => f.id)),
  };
}
