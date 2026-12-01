/**
 * Project filter fields for the shared filter bar (ui/filter-bar). Pill field
 * ids are GitHub filter qualifiers, so pills and the view's filter string
 * round-trip (model/filter.ts).
 */
import { CircleDot, FolderGit2, Shapes, Tag, User } from "lucide-react";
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
import type { Item } from "../data/types";
import type { ProjectSchema } from "../model/schema";
import { fieldIcon, OptionGlyph } from "./fields";

type Choice = { value: string; label: string; icon?: ReactNode };

function makePicker(choices: Choice[], placeholder: string): ComponentType<FilterValuePickerProps> {
  return function ValuePicker({ value, onSelect }) {
    const [query, setQuery] = useState("");
    const q = query.trim().toLowerCase();
    const list = q ? choices.filter((c) => c.label.toLowerCase().includes(q)) : choices;
    return (
      <Command shouldFilter={false}>
        <CommandInput
          value={query}
          onValueChange={setQuery}
          placeholder={placeholder}
          className="text-ui"
        />
        <CommandList>
          <CommandEmpty>No matches.</CommandEmpty>
          <CommandGroup>
            {list.map((c) => (
              <CommandItem
                key={c.value}
                value={c.value}
                onSelect={() => onSelect(c.value)}
                className="gap-2"
              >
                <span
                  className={cn(
                    "inline-block w-3",
                    value === c.value ? "text-foreground" : "opacity-0",
                  )}
                >
                  ✓
                </span>
                {c.icon}
                <span className="truncate">{c.label}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </Command>
    );
  };
}

const qualifier = (name: string) => name.toLowerCase().replace(/\s+/g, "-");

export function buildProjectFilterFields(schema: ProjectSchema, items: Item[]): FilterFieldDef[] {
  const fields: FilterFieldDef[] = [];
  for (const f of schema.custom) {
    if (f.dataType !== "SINGLE_SELECT" && f.dataType !== "ITERATION") continue;
    const choices: Choice[] =
      f.dataType === "SINGLE_SELECT"
        ? (f.options ?? []).map((o) => ({
            value: o.name,
            label: o.name,
            icon: <OptionGlyph schema={schema} field={f} optionId={o.id} />,
          }))
        : [
            { value: "@current", label: "Current iteration" },
            { value: "@next", label: "Next iteration" },
            { value: "@previous", label: "Previous iteration" },
            ...(f.configuration?.iterations ?? []).map((it) => ({
              value: it.title,
              label: it.title,
            })),
          ];
    const byName = new Map(choices.map((c) => [c.value, c]));
    const Icon = f.id === schema.status?.id ? CircleDot : fieldIcon(f);
    fields.push({
      id: qualifier(f.name),
      label: f.name,
      icon: Icon as ComponentType<SVGProps<SVGSVGElement>>,
      ValuePicker: makePicker(choices, `Filter ${f.name.toLowerCase()}…`),
      renderValue: (v) => (
        <span className="flex items-center gap-1">
          {byName.get(v)?.icon}
          {byName.get(v)?.label ?? v}
        </span>
      ),
    });
  }
  const people = new Map<string, string>();
  const labels = new Set<string>();
  const repos = new Set<string>();
  for (const i of items) {
    for (const a of i.content.assignees) people.set(a.login, a.avatarUrl);
    for (const l of i.content.labels) labels.add(l.name);
    if (i.content.repository) repos.add(i.content.repository.nameWithOwner);
  }
  const personChoices: Choice[] = [
    { value: "@me", label: "Me" },
    ...[...people]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([login, url]) => ({
        value: login,
        label: login,
        icon: <Avatar login={login} avatarUrl={url} size="xs" />,
      })),
  ];
  fields.push({
    id: "assignee",
    label: "Assignee",
    icon: User as ComponentType<SVGProps<SVGSVGElement>>,
    ValuePicker: makePicker(personChoices, "Filter people…"),
    renderValue: (v) => <span className="font-mono">{v}</span>,
  });
  fields.push({
    id: "label",
    label: "Label",
    icon: Tag as ComponentType<SVGProps<SVGSVGElement>>,
    ValuePicker: makePicker(
      [...labels].sort().map((l) => ({ value: l, label: l })),
      "Filter labels…",
    ),
    renderValue: (v) => <span>{v}</span>,
  });
  if (repos.size > 1)
    fields.push({
      id: "repo",
      label: "Repository",
      icon: FolderGit2 as ComponentType<SVGProps<SVGSVGElement>>,
      ValuePicker: makePicker(
        [...repos].sort().map((r) => ({ value: r, label: r })),
        "Filter repositories…",
      ),
      renderValue: (v) => <span className="font-mono">{v}</span>,
    });
  fields.push({
    id: "is",
    label: "Type",
    icon: Shapes as ComponentType<SVGProps<SVGSVGElement>>,
    negatable: true,
    ValuePicker: makePicker(
      [
        { value: "open", label: "Open" },
        { value: "closed", label: "Closed" },
        { value: "issue", label: "Issue" },
        { value: "pr", label: "Pull request" },
        { value: "draft", label: "Draft" },
      ],
      "Filter type…",
    ),
    renderValue: (v) => (
      <span>
        {(
          {
            open: "Open",
            closed: "Closed",
            issue: "Issue",
            pr: "Pull request",
            draft: "Draft",
          } as Record<string, string>
        )[v] ?? v}
      </span>
    ),
  });
  return fields;
}
