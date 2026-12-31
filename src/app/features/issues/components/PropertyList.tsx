import { ChevronDown } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { Avatar } from "@/app/components/ui/avatar";
import { ProfileLink } from "@/app/components/user/ProfileLink";
import { IssueTypeDot } from "@/app/features/issues/components/IssueTypeDot";
import { LabelPill } from "@/app/features/issues/components/LabelPill";
import { formatShortDate } from "@/app/features/issues/dates";
import { useAssignableUsers, useIssueTypes, useMilestones } from "@/app/features/issues/repoData";
import type { IssueLabel } from "@/app/features/issues/schemas";
import {
  SidebarPicker,
  type SidebarPickerProps,
} from "@/app/features/pulls/components/SidebarPicker";
import { useRepoLabels } from "@/app/features/pulls/pickers";
import { useMe } from "@/app/hooks/useMe";
import { cn } from "@/app/lib/cn";
import { useCanMutate } from "@/app/lib/connectivity";
import { describeError } from "@/app/lib/github/errors";

// One quiet line per property: its name, its value, and a click to change it.
// The issue page and the new issue page show the same list.

/** A small action written into a value. */
export const TEXT_BUTTON =
  "pointer-events-auto rounded-sm text-foreground underline-offset-2 outline-none enabled:hover:underline focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50";

export function PropertyList({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("-mx-2 flex flex-col gap-px", className)}>{children}</div>;
}

/** What to show in place of a value nobody set. */
export function NoValue({ children = "None" }: { children?: ReactNode }) {
  return <span className="text-(--color-fg-faint)">{children}</span>;
}

type Picker = Omit<SidebarPickerProps, "trigger" | "ariaLabel">;

/**
 * With `picker` the whole row opens it. Links inside the value stay clickable:
 * give them `pointer-events-auto`.
 */
export function Property({
  label,
  children,
  picker,
  action,
}: {
  label: string;
  children: ReactNode;
  picker?: Picker;
  /** A control at the end of a row that has no picker. */
  action?: ReactNode;
}) {
  const { canMutate, reason } = useCanMutate();
  return (
    <div
      className={cn(
        "group/property relative flex min-h-8 items-start gap-2 rounded-md px-2 py-1.5 text-ui transition-colors",
        picker && "hover:bg-muted has-data-[state=open]:bg-muted",
      )}
    >
      {picker && (
        <SidebarPicker
          {...picker}
          ariaLabel={`Edit ${label.toLowerCase()}`}
          trigger={
            <button
              type="button"
              aria-label={`Edit ${label.toLowerCase()}`}
              disabled={!canMutate}
              title={reason}
              className="absolute inset-0 rounded-md outline-none focus-visible:ring-1 focus-visible:ring-ring"
            />
          }
        />
      )}
      <span className="w-22 shrink-0 text-muted-foreground">{label}</span>
      <div
        className={cn(
          "relative min-w-0 flex-1 text-foreground [overflow-wrap:anywhere]",
          picker && "pointer-events-none",
        )}
      >
        {children}
      </div>
      {picker && (
        <ChevronDown
          aria-hidden
          className="pointer-events-none relative mt-0.5 size-3.5 shrink-0 text-(--color-fg-faint) opacity-0 transition-opacity group-focus-within/property:opacity-100 group-hover/property:opacity-100 [@media(hover:none)]:opacity-100"
        />
      )}
      {action && <div className="relative -my-0.5 shrink-0">{action}</div>}
    </div>
  );
}

/** Ask for the choices once the picker is first opened, or when the value needs them. */
function useOpened() {
  const [opened, setOpened] = useState(false);
  return [opened, (open: boolean) => open && setOpened(true)] as const;
}

const failed = (query: { isError: boolean; error: unknown }, empty: string) =>
  query.isError ? `Couldn't load these. ${describeError(query.error)}` : empty;

type Where = { owner: string; repo: string; canEdit: boolean };

export function LabelsProperty({
  owner,
  repo,
  canEdit,
  labels,
  onToggle,
}: Where & {
  labels: Pick<IssueLabel, "name" | "color" | "description">[];
  onToggle: (name: string, next: boolean) => void;
}) {
  const query = useRepoLabels(owner, repo);
  const items = useMemo(
    () =>
      (query.data ?? []).map((l) => ({
        id: l.name,
        label: l.name,
        description: l.description,
        color: l.color,
      })),
    [query.data],
  );
  return (
    <Property
      label="Labels"
      picker={
        canEdit
          ? {
              title: "Labels",
              items,
              selectedIds: new Set(labels.map((l) => l.name)),
              onToggle,
              loading: query.isPending,
              placeholder: "Filter labels…",
              emptyText: failed(query, "No labels match"),
            }
          : undefined
      }
    >
      {labels.length ? (
        <span className="-my-px flex flex-wrap gap-1">
          {labels.map((label) => (
            <LabelPill key={label.name} label={label} size="xs" className="max-w-full truncate" />
          ))}
        </span>
      ) : (
        <NoValue />
      )}
    </Property>
  );
}

export function AssigneesProperty({
  owner,
  repo,
  canEdit,
  assignees,
  onToggle,
}: Where & {
  assignees: { login: string; avatar_url?: string }[];
  onToggle: (login: string, next: boolean) => void;
}) {
  const [opened, onOpenChange] = useOpened();
  const { data: me } = useMe();
  const query = useAssignableUsers(owner, repo, opened);
  const items = useMemo(() => {
    const users = (query.data ?? []).map((u) => ({
      id: u.login,
      label: u.login,
      avatarUrl: u.avatar_url,
    }));
    // Assigning yourself is the common case.
    return users.sort((a, b) => Number(b.id === me?.login) - Number(a.id === me?.login));
  }, [query.data, me?.login]);
  const canAssignMe =
    canEdit && !assignees.length && !!me && (!query.data || items[0]?.id === me.login);
  return (
    <Property
      label="Assignees"
      picker={
        canEdit
          ? {
              title: "Assignees",
              items,
              selectedIds: new Set(assignees.map((a) => a.login)),
              onToggle,
              onOpenChange,
              loading: query.isLoading,
              placeholder: "Filter people…",
              emptyText: failed(query, "Nobody matches"),
            }
          : undefined
      }
    >
      {assignees.length ? (
        <span className="flex flex-col gap-1">
          {assignees.map((user) => (
            <ProfileLink
              key={user.login}
              login={user.login}
              className="pointer-events-auto inline-flex w-fit max-w-full items-center gap-1.5 underline-offset-2 hover:underline"
            >
              <Avatar login={user.login} avatarUrl={user.avatar_url} size="xs" />
              <span className="truncate">{user.login}</span>
            </ProfileLink>
          ))}
        </span>
      ) : (
        <NoValue>
          None
          {canAssignMe && (
            <>
              {" · "}
              <button
                type="button"
                onClick={() => onToggle(me.login, true)}
                className={TEXT_BUTTON}
              >
                Assign yourself
              </button>
            </>
          )}
        </NoValue>
      )}
    </Property>
  );
}

export function MilestoneProperty({
  owner,
  repo,
  canEdit,
  milestone,
  onChange,
}: Where & {
  milestone: { id: number; title: string } | null | undefined;
  onChange: (next: { id: number; number: number; title: string } | null) => void;
}) {
  const [opened, onOpenChange] = useOpened();
  const query = useMilestones(owner, repo, opened);
  const items = useMemo(
    () =>
      (query.data ?? []).map((m) => ({
        id: String(m.id),
        label: m.due_on ? `${m.title} · due ${formatShortDate(m.due_on)}` : m.title,
        group: m.state === "open" ? "Open" : "Closed",
      })),
    [query.data],
  );
  return (
    <Property
      label="Milestone"
      picker={
        canEdit
          ? {
              title: "Milestone",
              items,
              selectedIds: new Set(milestone ? [String(milestone.id)] : []),
              // Picking the current one again clears it.
              onToggle: (id, next) => {
                const picked = query.data?.find((m) => String(m.id) === id);
                onChange(next && picked ? picked : null);
              },
              onOpenChange,
              closeOnSelect: true,
              loading: query.isLoading,
              placeholder: "Filter milestones…",
              emptyText: failed(query, "No milestones"),
            }
          : undefined
      }
    >
      {milestone ? milestone.title : <NoValue />}
    </Property>
  );
}

/** Nothing at all where the owner hasn't set up issue types. */
export function TypeProperty({
  owner,
  repo,
  canEdit,
  type,
  onChange,
}: Where & {
  type: { name: string; color?: string | null } | null | undefined;
  onChange: (next: { name: string; color?: string | null } | null) => void;
}) {
  const query = useIssueTypes(owner, repo);
  if (!type && !query.data?.length) return null;
  return (
    <Property
      label="Type"
      picker={
        canEdit && query.data?.length
          ? {
              title: "Type",
              items: query.data.map((t) => ({
                id: t.name,
                label: t.name,
                icon: <IssueTypeDot color={t.color} />,
              })),
              selectedIds: new Set(type ? [type.name] : []),
              onToggle: (name, next) =>
                onChange(next ? (query.data.find((t) => t.name === name) ?? null) : null),
              closeOnSelect: true,
              quickKeys: true,
              placeholder: "Filter types…",
            }
          : undefined
      }
    >
      {type ? (
        <span className="inline-flex items-center gap-1.5">
          <IssueTypeDot
            color={type.color ?? query.data?.find((t) => t.name === type.name)?.color}
          />
          {type.name}
        </span>
      ) : (
        <NoValue />
      )}
    </Property>
  );
}
