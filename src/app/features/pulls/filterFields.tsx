import {
  CircleDashed,
  Clock,
  GitBranch,
  ListChecks,
  type LucideIcon,
  MessageSquareCheck,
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
import type { PullsChecks, PullsReview } from "@/app/features/pulls/search";
import { buildRepoFilterFields } from "@/app/features/repo/filterFields";
import { useDebouncedValue } from "@/app/hooks/useDebouncedValue";
import { useRefSearch } from "@/app/hooks/useRepoRefs";
import { cn } from "@/app/lib/cn";

// ─── Pull request filter fields ────────────────────────────────────────────
//
// Label, author, assignee and reviewer come from the shared repo fields; the
// rest only make sense for pull requests.

type Option<T extends string> = { value: T; label: string };

const DRAFT: Option<"true" | "false">[] = [
  { value: "true", label: "Draft" },
  { value: "false", label: "Ready for review" },
];
const REVIEW: Option<PullsReview>[] = [
  { value: "required", label: "Review required" },
  { value: "approved", label: "Approved" },
  { value: "changes_requested", label: "Changes requested" },
  { value: "none", label: "No reviews" },
];
const CHECKS: Option<PullsChecks>[] = [
  { value: "success", label: "Passing" },
  { value: "failure", label: "Failing" },
  { value: "pending", label: "Running" },
];

export function buildPrFilterFields({
  owner,
  repo,
  labels,
  collaborators,
}: { owner: string; repo: string } & Parameters<
  typeof buildRepoFilterFields
>[0]): FilterFieldDef[] {
  const shared = buildRepoFilterFields({ labels, collaborators });
  const reviewer = shared.find((field) => field.id === "reviewer");
  return [
    choiceField("draft", "Draft", CircleDashed, DRAFT),
    choiceField("review", "Review", MessageSquareCheck, REVIEW),
    choiceField("checks", "Checks", ListChecks, CHECKS),
    ...shared,
    ...(reviewer
      ? [{ ...reviewer, id: "requested", label: "Review requested from", icon: Clock }]
      : []),
    {
      id: "base",
      label: "Base branch",
      icon: GitBranch,
      ValuePicker: (props) => <BranchValuePicker owner={owner} repo={repo} {...props} />,
      renderValue: (value) => <span className="font-mono text-caption">{value}</span>,
    },
  ];
}

function choiceField(
  id: string,
  label: string,
  icon: LucideIcon,
  options: Option<string>[],
): FilterFieldDef {
  return {
    id,
    label,
    icon,
    negatable: false,
    ValuePicker: ({ value, onSelect }) => (
      <Command>
        <CommandList>
          <CommandGroup>
            {options.map((option) => (
              <Choice
                key={option.value}
                value={option.value}
                selected={value === option.value}
                onSelect={onSelect}
              >
                {option.label}
              </Choice>
            ))}
          </CommandGroup>
        </CommandList>
      </Command>
    ),
    renderValue: (value) => options.find((option) => option.value === value)?.label ?? value,
  };
}

function BranchValuePicker({
  owner,
  repo,
  value,
  onSelect,
}: { owner: string; repo: string } & FilterValuePickerProps) {
  const [query, setQuery] = useState("");
  const term = useDebouncedValue(query.trim());
  const branches = useRefSearch(owner, repo, "branch", term);
  return (
    <Command shouldFilter={false}>
      <CommandInput
        value={query}
        onValueChange={setQuery}
        placeholder="Find a branch…"
        className="text-ui"
      />
      <CommandList>
        <CommandEmpty>
          {branches.isPending
            ? "Loading branches…"
            : branches.isError
              ? "Couldn't load branches."
              : "No branches match."}
        </CommandEmpty>
        <CommandGroup>
          {branches.data?.names.map((name) => (
            <Choice key={name} value={name} selected={value === name} onSelect={onSelect}>
              <span className="truncate font-mono text-caption">{name}</span>
            </Choice>
          ))}
        </CommandGroup>
      </CommandList>
    </Command>
  );
}

function Choice({
  value,
  selected,
  onSelect,
  children,
}: {
  value: string;
  selected: boolean;
  onSelect: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <CommandItem value={value} onSelect={() => onSelect(value)}>
      <span
        aria-hidden
        className={cn("inline-block w-3", selected ? "text-foreground" : "opacity-0")}
      >
        ✓
      </span>
      {children}
    </CommandItem>
  );
}
