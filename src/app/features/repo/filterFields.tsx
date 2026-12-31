import {
  Check,
  Flag,
  type LucideIcon,
  Minus,
  Shapes,
  Tag,
  User,
  UserCheck,
  UserRound,
  Users,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/app/components/ui/command";
import type { FilterFieldDef, FilterValuePickerProps } from "@/app/components/ui/filter-bar";
import { IssueTypeDot } from "@/app/features/issues/components/IssueTypeDot";
import { LabelPill } from "@/app/features/issues/components/LabelPill";
import { ME, NONE } from "@/app/features/issues/filters";
import { labelStyle } from "@/app/features/issues/utils";
import type { RepoLabel } from "@/app/features/pulls/pickers";
import { cn } from "@/app/lib/cn";

// ─── Repo-scoped filter fields ─────────────────────────────────────────────
//
// Shared by pull requests and issues. `include` picks the fields; `special`
// adds "Me" and "No label" style values, for lists whose search understands
// them (see `pillQualifiers`).

export type RepoFilterFieldId = "label" | "author" | "assignee" | "reviewer" | "milestone" | "type";

type FilterUser = { login: string; avatar_url: string };
type FilterMilestone = { id: number; title: string; state: string };
type FilterType = { name: string; color: string };

const NONE_TEXT: Partial<Record<RepoFilterFieldId, string>> = {
  label: "No label",
  assignee: "No one",
  milestone: "No milestone",
  type: "No type",
};

export function buildRepoFilterFields({
  labels,
  collaborators,
  milestones = [],
  types = [],
  include = ["label", "author", "assignee", "reviewer"],
  special = false,
}: {
  labels: readonly RepoLabel[];
  collaborators: readonly FilterUser[];
  milestones?: readonly FilterMilestone[];
  types?: readonly FilterType[];
  include?: RepoFilterFieldId[];
  special?: boolean;
}): FilterFieldDef[] {
  const labelByName = new Map(labels.map((l) => [l.name, l]));
  const userByLogin = new Map(collaborators.map((c) => [c.login, c]));
  const typeByName = new Map(types.map((t) => [t.name, t]));

  const none = (id: RepoFilterFieldId, value: string | undefined, query: string) => {
    const text = NONE_TEXT[id];
    if (!special || !text || !includes(text, query)) return null;
    return { value: NONE, icon: Minus, text, selected: value === NONE };
  };

  function LabelPicker({ value, onSelect }: FilterValuePickerProps) {
    const [query, setQuery] = useState("");
    return (
      <Picker
        query={query}
        onQueryChange={setQuery}
        placeholder="Find a label…"
        empty="No labels match."
        onSelect={onSelect}
        special={[none("label", value, query)]}
      >
        {labels
          .filter((label) => includes(label.name, query))
          .map((label) => (
            <Option
              key={label.id}
              value={label.name}
              selected={value === label.name}
              onSelect={onSelect}
            >
              <LabelPill label={{ ...label, description: label.description ?? null }} size="xs" />
            </Option>
          ))}
      </Picker>
    );
  }

  const userPicker = (id: RepoFilterFieldId) =>
    function UserPicker({ value, onSelect }: FilterValuePickerProps) {
      const [query, setQuery] = useState("");
      const found = collaborators.filter((user) => includes(user.login, query));
      const typed = isLikelyLogin(query) ? query.trim() : null;
      return (
        <Picker
          query={query}
          onQueryChange={setQuery}
          placeholder="Find a person…"
          empty="Type a GitHub username."
          onSelect={onSelect}
          special={[
            special && includes("me", query)
              ? { value: ME, icon: UserRound, text: "Me", selected: value === ME }
              : null,
            none(id, value, query),
          ]}
        >
          {typed && !found.some((user) => user.login.toLowerCase() === typed.toLowerCase()) && (
            <Option value={typed} onSelect={onSelect}>
              <User className="size-3.5 text-muted-foreground" aria-hidden />
              Use <span className="font-mono">{typed}</span>
            </Option>
          )}
          {found.map((user) => (
            <Option
              key={user.login}
              value={user.login}
              selected={value === user.login}
              onSelect={onSelect}
            >
              <img src={user.avatar_url} alt="" className="size-4 rounded-full" />
              <span className="truncate font-mono text-caption">{user.login}</span>
            </Option>
          ))}
        </Picker>
      );
    };

  function MilestonePicker({ value, onSelect }: FilterValuePickerProps) {
    const [query, setQuery] = useState("");
    return (
      <Picker
        query={query}
        onQueryChange={setQuery}
        placeholder="Find a milestone…"
        empty={milestones.length ? "No milestones match." : "This repository has no milestones."}
        onSelect={onSelect}
        special={[none("milestone", value, query)]}
      >
        {milestones
          .filter((milestone) => includes(milestone.title, query))
          .map((milestone) => (
            <Option
              key={milestone.id}
              value={milestone.title}
              selected={value === milestone.title}
              onSelect={onSelect}
            >
              <span className="truncate">{milestone.title}</span>
              {milestone.state === "closed" && (
                <span className="ml-auto text-caption text-muted-foreground">Closed</span>
              )}
            </Option>
          ))}
      </Picker>
    );
  }

  function TypePicker({ value, onSelect }: FilterValuePickerProps) {
    const [query, setQuery] = useState("");
    return (
      <Picker
        query={query}
        onQueryChange={setQuery}
        placeholder="Find a type…"
        empty="No types match."
        onSelect={onSelect}
        special={[none("type", value, query)]}
      >
        {types
          .filter((type) => includes(type.name, query))
          .map((type) => (
            <Option
              key={type.name}
              value={type.name}
              selected={value === type.name}
              onSelect={onSelect}
            >
              <IssueTypeDot color={type.color} />
              {type.name}
            </Option>
          ))}
      </Picker>
    );
  }

  const text = (id: RepoFilterFieldId, render: (value: string) => ReactNode) =>
    function renderValue(value: string) {
      if (value === NONE) return <span>{NONE_TEXT[id] ?? "None"}</span>;
      if (value === ME) return <span>Me</span>;
      return render(value);
    };
  const renderUser = (value: string) => {
    const user = userByLogin.get(value);
    return (
      <span className="flex items-center gap-1">
        {user && <img src={user.avatar_url} alt="" className="size-3.5 rounded-full" />}
        <span className="font-mono">{value}</span>
      </span>
    );
  };
  const userField = (id: RepoFilterFieldId, label: string, icon: LucideIcon): FilterFieldDef => ({
    id,
    label,
    icon,
    ValuePicker: userPicker(id),
    renderValue: text(id, renderUser),
  });

  const all: Record<RepoFilterFieldId, FilterFieldDef> = {
    label: {
      id: "label",
      label: "Label",
      icon: Tag,
      ValuePicker: LabelPicker,
      renderValue: text("label", (value) => <span>{value}</span>),
      valueStyle: (value) => {
        const label = labelByName.get(value);
        if (!label) return undefined;
        const { backgroundColor, color } = labelStyle(label.color);
        return { backgroundColor, color };
      },
    },
    author: userField("author", "Author", User),
    assignee: userField("assignee", "Assignee", UserCheck),
    reviewer: userField("reviewer", "Reviewer", Users),
    milestone: {
      id: "milestone",
      label: "Milestone",
      icon: Flag,
      ValuePicker: MilestonePicker,
      renderValue: text("milestone", (value) => <span>{value}</span>),
    },
    type: {
      id: "type",
      label: "Type",
      icon: Shapes,
      ValuePicker: TypePicker,
      renderValue: text("type", (value) => (
        <span className="flex items-center gap-1.5">
          <IssueTypeDot color={typeByName.get(value)?.color} />
          {value}
        </span>
      )),
    },
  };

  return include.map((id) => all[id]);
}

type Special = { value: string; icon: LucideIcon; text: string; selected: boolean };

function Picker({
  query,
  onQueryChange,
  placeholder,
  empty,
  special,
  onSelect,
  children,
}: {
  query: string;
  onQueryChange: (query: string) => void;
  placeholder: string;
  empty: string;
  special: (Special | null)[];
  onSelect: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <Command shouldFilter={false}>
      <CommandInput
        value={query}
        onValueChange={onQueryChange}
        placeholder={placeholder}
        className="text-ui"
      />
      <CommandList>
        <CommandEmpty>{empty}</CommandEmpty>
        <CommandGroup>
          {special.map(
            (option) =>
              option && (
                <Option
                  key={option.value}
                  value={option.value}
                  selected={option.selected}
                  onSelect={onSelect}
                >
                  <option.icon className="size-3.5 text-muted-foreground" aria-hidden />
                  {option.text}
                </Option>
              ),
          )}
          {children}
        </CommandGroup>
      </CommandList>
    </Command>
  );
}

function Option({
  value,
  selected = false,
  onSelect,
  children,
}: {
  value: string;
  selected?: boolean;
  onSelect: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <CommandItem value={value} onSelect={() => onSelect(value)}>
      <Check aria-hidden className={cn("size-3", !selected && "opacity-0")} />
      {children}
    </CommandItem>
  );
}

function includes(text: string, query: string) {
  return text.toLowerCase().includes(query.trim().toLowerCase());
}

function isLikelyLogin(value: string): boolean {
  return /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?$/.test(value.trim());
}
