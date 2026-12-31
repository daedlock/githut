/**
 * Assignees, labels and milestone of an issue or pull request. The list, the
 * board, the bulk bar and the item panel all edit through this one picker.
 */
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { Avatar } from "@/app/components/ui/avatar";
import { type PickerItem, SidebarPicker } from "@/app/features/pulls/components/SidebarPicker";
import { explain } from "../data/errors";
import { useRepoPeopleSearch, useRepoPickers } from "../data/queries";
import type { ItemContent, Label, Person } from "../data/types";

export type ContentKind = "assignees" | "labels" | "milestone";
export type MilestoneChoice = { id: string; title: string; dueOn: string | null; number: number };

const TITLE: Record<ContentKind, string> = {
  assignees: "Assign people",
  labels: "Apply labels",
  milestone: "Set milestone",
};

const idsOf = (c: ItemContent, kind: ContentKind) =>
  kind === "assignees"
    ? c.assignees.map((a) => a.login)
    : kind === "labels"
      ? c.labels.map((l) => l.name)
      : c.milestone
        ? [c.milestone.id]
        : [];

export function ContentPicker({
  kind,
  contents,
  open,
  onOpenChange,
  onAssignees,
  onLabels,
  onMilestone,
  trigger,
}: {
  kind: ContentKind;
  /** Everything being edited. The choices need them all in one repository. */
  contents: ItemContent[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAssignees: (add: Person[], remove: Person[]) => void;
  onLabels: (add: Label[], remove: Label[]) => void;
  onMilestone: (next: MilestoneChoice | null) => void;
  trigger: ReactNode;
}) {
  const repos = new Set(contents.flatMap((c) => c.repository?.nameWithOwner ?? []));
  const repoName = open && repos.size === 1 ? [...repos][0]! : null;
  const repo = useRepoPickers(repoName);
  const [query, setQuery] = useState("");
  const people = useRepoPeopleSearch(
    kind === "assignees" && repo.data?.morePeople ? repoName : null,
    useDebounced(query.trim(), 200),
  );
  const candidates = useMemo(() => {
    const known = new Map<string, Person>();
    for (const c of contents) for (const a of c.assignees) known.set(a.login, a);
    for (const p of [...(repo.data?.people ?? []), ...(people.data ?? [])]) known.set(p.login, p);
    return known;
  }, [contents, repo.data, people.data]);

  const options: PickerItem[] = useMemo(() => {
    if (!repo.data) return [];
    if (kind === "assignees")
      return [...candidates.values()].map((p) => ({
        id: p.login,
        label: p.login,
        icon: <Avatar login={p.login} avatarUrl={p.avatarUrl} size="sm" />,
      }));
    if (kind === "labels")
      return repo.data.labels.map((l) => ({ id: l.name, label: l.name, color: l.color }));
    return repo.data.milestones.map((m) => ({ id: m.id, label: m.title }));
  }, [repo.data, kind, candidates]);

  const { selected, mixed } = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of contents)
      for (const id of idsOf(c, kind)) counts.set(id, (counts.get(id) ?? 0) + 1);
    const all = new Set<string>();
    const some = new Set<string>();
    for (const [id, n] of counts) (n === contents.length ? all : some).add(id);
    return { selected: all, mixed: some };
  }, [contents, kind]);

  const emptyText = !repos.size
    ? "Convert the draft to an issue first"
    : repos.size > 1
      ? "Select items from one repository"
      : repo.isError
        ? `Couldn't load choices. ${explain(repo.error)}`
        : people.isFetching
          ? "Searching…"
          : query
            ? "No matches"
            : `This repository has no ${kind === "milestone" ? "open milestones" : kind}`;
  return (
    <SidebarPicker
      title={TITLE[kind]}
      ariaLabel={TITLE[kind]}
      items={options}
      selectedIds={selected}
      mixedIds={mixed}
      loading={!!repoName && repo.isPending}
      emptyText={emptyText}
      onQueryChange={setQuery}
      open={open}
      onOpenChange={(next) => {
        if (!next) setQuery("");
        onOpenChange(next);
      }}
      closeOnSelect={kind === "milestone"}
      align="start"
      trigger={trigger}
      onToggle={(id, next) => {
        if (kind === "assignees") {
          const person = candidates.get(id);
          if (person) onAssignees(next ? [person] : [], next ? [] : [person]);
        } else if (kind === "labels") {
          const label = repo.data?.labels.find((l) => l.name === id);
          if (label) onLabels(next ? [label] : [], next ? [] : [label]);
        } else {
          const m = repo.data?.milestones.find((x) => x.id === id);
          onMilestone(next && m ? m : null);
        }
      }}
    />
  );
}

export function useDebounced(value: string, ms: number) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return settled;
}
