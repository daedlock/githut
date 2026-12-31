/**
 * The dense single-line List row (docs/design/projects.md §5.1): fixed
 * priority / status / ID / assignee slots so every column scans straight
 * down; set values pack on the right; nothing appears on hover.
 */
import { Link } from "@tanstack/react-router";
import { CalendarDays, Milestone } from "lucide-react";
import { type MouseEvent, memo, type ReactNode } from "react";
import { Avatar } from "@/app/components/ui/avatar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/app/components/ui/tooltip";
import { LabelPill } from "@/app/features/issues/components/LabelPill";
import { PrStateIcon } from "@/app/features/pulls/components/PrStatePill";
import { BulkRowCheckbox, useBulkRow } from "@/app/features/repo/components/BulkSelection";
import { cn } from "@/app/lib/cn";
import type { Field, Item } from "../data/types";
import { closedWithoutStatus, hasEditor, type ProjectSchema } from "../model/schema";
import { chipContent, fmtDate, valueText } from "./fields";
import {
  ItemId,
  ItemStateGlyph,
  itemIdentifier,
  PriorityIcon,
  ProjectStatusIcon,
  RestrictedGlyph,
} from "./glyphs";

export type EditTarget =
  | { kind: "field"; fieldId: string }
  | { kind: "assignees" }
  | { kind: "labels" }
  | { kind: "milestone" };

export interface RowConfig {
  schema: ProjectSchema;
  projectOwner: string;
  showPriority: boolean;
  /** The ID column (off when every item in view is a draft: nothing to show). */
  showIds: boolean;
  /** Everything in view is in one repository, so `#n` identifies an item. */
  shortIds: boolean;
  showMilestone: boolean;
  /** Packed chips, in display order. */
  chipFields: Field[];
  showLabels: boolean;
  showAssignees: boolean;
  showLinkedPrs: boolean;
  showSubIssues: boolean;
  canEdit: boolean;
  /** Search params for the item link (keeps the view). */
  itemSearch: (itemId: string) => Record<string, unknown>;
  onOpen: (item: Item, event: MouseEvent) => void;
  /** Keyboard or pointer focus landed on this item's link (roving tab stop). */
  onFocusItem: (id: string) => void;
  onEdit: (item: Item, target: EditTarget, anchor: HTMLElement) => void;
  /** Wraps a row or card in its context menu. */
  menu?: (item: Item, node: ReactNode) => ReactNode;
  /** Roadmap on a phone: a Start → Target chip that stays visible at every width. */
  dateRange?: { start: Field | null; target: Field | null };
}

/** Spoken summary of a row (roving tabindex: one name says it all). */
export function itemAccessibleName(
  item: Item,
  config: Pick<RowConfig, "schema" | "projectOwner" | "chipFields">,
) {
  const c = item.content;
  const parts = [itemIdentifier(c, config.projectOwner), c.title];
  const { schema } = config;
  for (const f of [schema.status, schema.priority, ...config.chipFields]) {
    if (!f) continue;
    const t = valueText(schema, f, item.values[f.id]);
    if (t) parts.push(f === schema.target ? `due ${t}` : t);
  }
  if (c.assignees.length) parts.push(`assigned ${c.assignees.map((a) => a.login).join(" and ")}`);
  if (c.state === "CLOSED" || c.state === "MERGED") parts.push(c.state.toLowerCase());
  return parts.filter(Boolean).join(", ");
}

function ChipButton({
  label,
  disabled,
  onClick,
  children,
  className,
}: {
  label: string;
  disabled: boolean;
  onClick: (anchor: HTMLElement) => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={label}
      disabled={disabled}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onClick(e.currentTarget);
      }}
      className={cn(
        "relative z-20 inline-flex h-6 max-w-40 shrink-0 items-center gap-1 rounded-md px-1.5",
        "text-caption tabular-nums text-muted-foreground outline-none transition-colors duration-120",
        "hover:bg-accent hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring",
        "disabled:pointer-events-none",
        className,
      )}
    >
      {children}
    </button>
  );
}

export const ItemRow = memo(function ItemRow({
  item,
  config,
  focused,
  current,
  departing,
  pending,
  rowRef,
}: {
  item: Item;
  config: RowConfig;
  /** Holds the list's single tab stop. */
  focused: boolean;
  /** Open in the item panel. */
  current: boolean;
  /** Departure-hold tag ("Moved to Done" / "Not in view"). */
  departing?: string;
  pending?: boolean;
  rowRef?: (el: HTMLAnchorElement | null) => void;
}) {
  const { schema, projectOwner } = config;
  const c = item.content;
  const restricted = c.type === "Redacted";
  const bulk = useBulkRow(restricted ? -1 : item.key);
  const editable = config.canEdit && !restricted;
  const status = schema.status;
  const priority = schema.priority;
  const statusValue = status ? item.values[status.id] : undefined;
  const priorityValue = priority ? item.values[priority.id] : undefined;
  const edit = (target: EditTarget) => (anchor: HTMLElement) => config.onEdit(item, target, anchor);

  const row = (
    <div
      data-item-row={item.id}
      {...(restricted ? {} : bulk?.rowProps)}
      className={cn(
        restricted ? "group relative rounded-lg" : bulk?.className,
        current && !bulk?.selected && "bg-accent",
        "active:bg-accent",
      )}
    >
      {!restricted && bulk && (
        <BulkRowCheckbox
          number={item.key}
          label={`Select ${`${itemIdentifier(c, projectOwner)} ${c.title}`.trim()}`}
          tabbable={false}
          // Phone: the gutter appears once selecting (enter from the row's menu).
          className={bulk.active ? undefined : "@max-[480px]/canvas:hidden"}
        />
      )}
      <div
        className={cn(
          "flex h-10 items-center gap-3 pr-4 pl-10 @max-[480px]/canvas:gap-2 @max-[480px]/canvas:pr-3",
          !bulk?.active && "@max-[480px]/canvas:pl-3",
        )}
      >
        {config.showPriority && priority && (
          <ChipButton
            label={`Priority: ${valueText(schema, priority, priorityValue) || "none"}`}
            disabled={!editable}
            onClick={edit({ kind: "field", fieldId: priority.id })}
            className="-mx-1 size-6 justify-center px-0 @max-[480px]/canvas:hidden"
          >
            <PriorityIcon
              field={priority}
              optionId={priorityValue?.kind === "option" ? priorityValue.optionId : undefined}
            />
          </ChipButton>
        )}
        {restricted ? (
          <RestrictedGlyph />
        ) : status ? (
          <ChipButton
            label={`Status: ${valueText(schema, status, statusValue) || "none"}`}
            disabled={!editable}
            onClick={edit({ kind: "field", fieldId: status.id })}
            className={cn("-mx-1 size-6 justify-center px-0", departing && "opacity-60")}
          >
            <ProjectStatusIcon
              field={status}
              optionId={statusValue?.kind === "option" ? statusValue.optionId : undefined}
            />
          </ChipButton>
        ) : null}
        {config.showIds && (
          <span className="w-(--id-w) shrink-0 @max-[480px]/canvas:hidden">
            {pending ? (
              <span className="flex items-center gap-1 text-caption text-muted-foreground">
                <span className="size-3 animate-spin rounded-full border border-current border-t-transparent" />
              </span>
            ) : (
              <ItemId content={c} projectOwner={projectOwner} short={config.shortIds} />
            )}
          </span>
        )}
        {c.number != null && !config.dateRange && (
          // Phone: the repository drops out; the number still identifies the row.
          <span className="hidden shrink-0 font-mono text-caption text-muted-foreground @max-[480px]/canvas:inline">
            #{c.number}
          </span>
        )}
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {closedWithoutStatus(schema, item) && <ItemStateGlyph content={c} />}
          {restricted ? (
            <span className="truncate text-body text-muted-foreground">Restricted item</span>
          ) : (
            <Link
              to="."
              search={config.itemSearch(item.id) as never}
              ref={rowRef}
              tabIndex={focused ? 0 : -1}
              data-item-link={item.id}
              aria-label={itemAccessibleName(item, config)}
              aria-current={current ? "true" : undefined}
              onFocus={() => config.onFocusItem(item.id)}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                config.onOpen(item, e);
              }}
              className={cn(
                "min-w-0 truncate text-body font-[475] outline-none",
                departing ? "text-muted-foreground" : "text-foreground",
                "after:absolute after:inset-0 after:z-10 after:rounded-lg after:content-['']",
                "focus-visible:after:ring-1 focus-visible:after:ring-ring",
              )}
            >
              {c.title}
            </Link>
          )}
          {config.showLabels && c.labels.length > 0 && (
            <span className="hidden shrink-0 items-center gap-1 @lg/canvas:flex">
              {c.labels.slice(0, 2).map((l) => (
                <LabelPill key={l.id} label={l} size="xs" className="relative z-20" />
              ))}
              {c.labels.length > 2 && (
                <span className="text-caption tabular-nums text-muted-foreground">
                  +{c.labels.length - 2}
                </span>
              )}
            </span>
          )}
        </div>
        {departing ? (
          <span className="shrink-0 text-caption text-foreground">{departing}</span>
        ) : (
          <span className="hidden shrink-0 items-center gap-1 @sm/canvas:flex">
            {config.chipFields.map((f, i) => {
              const chip = chipContent(schema, f, item);
              if (!chip) return null;
              return (
                <ChipButton
                  key={f.id}
                  label={`${f.name}: ${chip.text}`}
                  disabled={!editable || !hasEditor(f)}
                  onClick={edit({ kind: "field", fieldId: f.id })}
                  // Beside the peek the title needs the room more than the later fields.
                  className={cn(chip.tone, i > 1 && "@max-[768px]/canvas:hidden")}
                >
                  {chip.icon}
                  <span className="truncate">{chip.text}</span>
                </ChipButton>
              );
            })}
            {config.showMilestone && c.milestone && (
              <ChipButton
                label={`Milestone: ${c.milestone.title}`}
                disabled={!editable}
                onClick={edit({ kind: "milestone" })}
                className="@max-[768px]/canvas:hidden"
              >
                <Milestone aria-hidden className="size-3 shrink-0 text-(--color-fg-faint)" />
                <span className="truncate">{c.milestone.title}</span>
              </ChipButton>
            )}
            {config.showSubIssues && c.subIssues && (
              <span className="hidden h-6 items-center gap-1 px-1.5 text-caption tabular-nums text-muted-foreground @md/canvas:inline-flex">
                <ProgressRing value={c.subIssues.completed / c.subIssues.total} />
                {c.subIssues.completed}/{c.subIssues.total}
              </span>
            )}
            {config.showLinkedPrs && c.linkedPrs[0] && (
              <span className="hidden @md/canvas:contents">
                <LinkedPrChip pr={c.linkedPrs[0]} />
              </span>
            )}
          </span>
        )}
        {config.dateRange && (
          <DateRangeChip
            item={item}
            range={config.dateRange}
            disabled={!editable}
            onEdit={(fieldId, anchor) => config.onEdit(item, { kind: "field", fieldId }, anchor)}
          />
        )}
        {config.showAssignees && (
          <ChipButton
            label={
              c.assignees.length
                ? `Assignees: ${c.assignees.map((a) => a.login).join(", ")}`
                : "Assign"
            }
            disabled={!editable}
            onClick={edit({ kind: "assignees" })}
            className={cn(
              "w-14 justify-end px-0 hover:bg-transparent",
              // Phone: an empty slot collapses; beside the date chip (Roadmap) the title needs the room.
              (!c.assignees.length || config.dateRange) && "@max-[480px]/canvas:hidden",
            )}
          >
            <span className="flex -space-x-1.5">
              {c.assignees.slice(0, 3).map((a) => (
                <Avatar
                  key={a.login}
                  login={a.login}
                  avatarUrl={a.avatarUrl}
                  size="sm"
                  className="ring-2 ring-background"
                />
              ))}
            </span>
          </ChipButton>
        )}
      </div>
    </div>
  );
  return <>{config.menu ? config.menu(item, row) : row}</>;
});

export function LinkedPrChip({ pr }: { pr: Item["content"]["linkedPrs"][number] }) {
  const [owner = "", repo = ""] = pr.repository.split("/");
  const state = pr.state === "OPEN" && pr.isDraft ? "draft" : pr.state.toLowerCase();
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Link
          to="/$owner/$repo/pull/$number"
          params={{ owner, repo, number: pr.number }}
          tabIndex={-1}
          aria-label={`Linked pull request #${pr.number}, ${state}`}
          onClick={(e) => e.stopPropagation()}
          className="relative z-20 inline-flex h-6 items-center gap-1 rounded-md px-1.5 font-mono text-caption text-muted-foreground outline-none transition-colors duration-120 hover:bg-accent hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
        >
          <PrStateIcon state={state as "open" | "closed" | "merged" | "draft"} size={3} />#
          {pr.number}
        </Link>
      </TooltipTrigger>
      <TooltipContent>Linked pull request, {state}</TooltipContent>
    </Tooltip>
  );
}

function DateRangeChip({
  item,
  range,
  disabled,
  onEdit,
}: {
  item: Item;
  range: { start: Field | null; target: Field | null };
  disabled: boolean;
  onEdit: (fieldId: string, anchor: HTMLElement) => void;
}) {
  const iso = (f: Field | null) => {
    const v = f ? item.values[f.id] : undefined;
    return v?.kind === "date" ? v.date.slice(0, 10) : null;
  };
  const s = iso(range.start);
  const t = iso(range.target);
  const field = (!t && range.start) || range.target || range.start;
  if (!field || (!s && !t && disabled)) return null;
  // Same month reads as "Nov 10 → 21": the title keeps the width on a phone.
  const text =
    s && t
      ? `${fmtDate(s)} → ${s.slice(0, 7) === t.slice(0, 7) ? Number(t.slice(8)) : fmtDate(t)}`
      : s || t
        ? fmtDate((s ?? t)!)
        : null;
  return (
    <ChipButton
      label={
        text
          ? `Dates: ${[s, t]
              .filter((d): d is string => !!d)
              .map((d) => fmtDate(d, true))
              .join(" to ")}`
          : "Schedule"
      }
      disabled={disabled}
      onClick={(anchor) => onEdit(field.id, anchor)}
    >
      <CalendarDays aria-hidden className="size-3 shrink-0 @max-[480px]/canvas:hidden" />
      {text ? <span className="truncate">{text}</span> : <span>Schedule</span>}
    </ChipButton>
  );
}

export function ProgressRing({ value }: { value: number }) {
  const r = 4.5;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 12 12" className="size-3" aria-hidden="true" role="presentation">
      <circle
        cx="6"
        cy="6"
        r={r}
        fill="none"
        stroke="var(--color-fg-faint)"
        strokeOpacity=".5"
        strokeWidth="1.5"
      />
      <circle
        cx="6"
        cy="6"
        r={r}
        fill="none"
        stroke="var(--color-success)"
        strokeWidth="1.5"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - Math.min(1, Math.max(0, value)))}
        transform="rotate(-90 6 6)"
        strokeLinecap="round"
      />
    </svg>
  );
}
