/**
 * An item's properties as one list: the project's fields, then the issue's
 * own. A property nobody set waits in the "Add" row below, so the list only
 * holds what says something.
 */
import { Link } from "@tanstack/react-router";
import { ChevronDown, Flag, type LucideIcon, Plus } from "lucide-react";
import { type ReactNode, useState } from "react";
import { RepoMark } from "@/app/components/shell/RepoMark";
import { Avatar } from "@/app/components/ui/avatar";
import { Button } from "@/app/components/ui/button";
import { ProfileLink } from "@/app/components/user/ProfileLink";
import { LabelPill } from "@/app/features/issues/components/LabelPill";
import { cn } from "@/app/lib/cn";
import type { Field, FieldValue, Item, ItemDetail, ProjectMeta } from "../data/types";
import { hasEditor, type ProjectSchema } from "../model/schema";
import { type ContentKind, ContentPicker } from "./ContentPicker";
import {
  DatePicker,
  fieldIcon,
  fmtDate,
  InlineValueInput,
  OptionGlyph,
  OptionPicker,
  valueText,
} from "./fields";
import { ProjectStatusIcon } from "./glyphs";
import type { ItemPanelActions } from "./ItemPanel";

const LINK =
  "pointer-events-auto rounded-sm underline-offset-2 outline-none hover:underline focus-visible:ring-1 focus-visible:ring-ring";

/**
 * Label, then value. With an `edit` control (an absolutely placed button) the
 * whole row opens it, while links inside the value keep working.
 */
export function PropertyRow({
  label,
  children,
  edit,
}: {
  label: string;
  children: ReactNode;
  edit?: ReactNode;
}) {
  return (
    <div
      className={cn(
        "group/prop relative -mx-2 flex min-h-8 items-start gap-2 rounded-md px-2 py-1.5 text-ui",
        edit && "transition-colors duration-120 hover:bg-muted has-data-[state=open]:bg-muted",
      )}
    >
      {edit}
      <span className="w-22 shrink-0 truncate leading-5 text-muted-foreground" title={label}>
        {label}
      </span>
      <div
        className={cn(
          "relative flex min-h-5 min-w-0 flex-1 items-center gap-1.5 text-foreground",
          edit && "pointer-events-none",
        )}
      >
        {children}
      </div>
      {edit && (
        <ChevronDown
          aria-hidden
          className="pointer-events-none relative mt-0.75 size-3.5 shrink-0 text-(--color-fg-faint) opacity-0 transition-opacity duration-120 group-focus-within/prop:opacity-100 group-hover/prop:opacity-100 [@media(hover:none)]:opacity-100"
        />
      )}
    </div>
  );
}

function RowTrigger(props: React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      {...props}
      className="absolute inset-0 rounded-md outline-none focus-visible:ring-1 focus-visible:ring-ring"
    />
  );
}

/** A quiet "+ Name" button, for a property or a section that is still empty. */
export function AddButton({
  icon: Icon = Plus,
  children,
  ...props
}: { icon?: LucideIcon } & React.ComponentProps<typeof Button>) {
  return (
    <Button
      variant="ghost"
      size="xs"
      {...props}
      className="max-w-full text-muted-foreground hover:text-foreground"
    >
      <Icon data-icon="inline-start" />
      <span className="truncate">{children}</span>
    </Button>
  );
}

const NAMES: Record<ContentKind, string> = {
  assignees: "Assignees",
  labels: "Labels",
  milestone: "Milestone",
};

/** The value of a project field, with the glyph its chips carry elsewhere. */
export function FieldText({
  field,
  item,
  schema,
}: {
  field: Field;
  item: Item;
  schema: ProjectSchema;
}) {
  const value = item.values[field.id];
  const Icon = fieldIcon(field);
  return (
    <>
      {field.dataType === "SINGLE_SELECT" ? (
        <OptionGlyph
          schema={schema}
          field={field}
          optionId={value?.kind === "option" ? value.optionId : undefined}
        />
      ) : (
        <span className="inline-flex size-4 shrink-0 items-center justify-center">
          <Icon aria-hidden className="size-3 text-(--color-fg-faint)" />
        </span>
      )}
      <span className="min-w-0 tabular-nums [overflow-wrap:anywhere]">
        {value?.kind === "date" ? fmtDate(value.date, true) : valueText(schema, field, value)}
      </span>
    </>
  );
}

export function ItemProperties({
  item,
  meta,
  schema,
  memberships,
  canEdit,
  actions,
}: {
  item: Item;
  meta: ProjectMeta;
  schema: ProjectSchema;
  memberships: ItemDetail["memberships"];
  canEdit: boolean;
  actions: ItemPanelActions;
}) {
  const c = item.content;
  const restricted = c.type === "Redacted";
  const isRepoItem = c.type === "Issue" || c.type === "PullRequest";
  const editFields = canEdit && !restricted;
  const editContent = canEdit && c.viewerCanUpdate && isRepoItem;
  // The property being edited stays where it was opened, so its picker
  // doesn't jump (and close) when the first label turns it into a row.
  const [active, setActive] = useState<{ id: string; asRow: boolean } | null>(null);

  const placed = (id: string, hasValue: boolean, editable: boolean) => {
    const asRow = active?.id === id ? active.asRow : hasValue;
    return {
      row: asRow,
      add: !asRow && editable,
      open: active?.id === id,
      onOpenChange: (open: boolean) =>
        setActive((a) => (open ? { id, asRow } : a?.id === id ? null : a)),
    };
  };

  const rows: ReactNode[] = [];
  const adds: ReactNode[] = [];

  for (const field of schema.custom) {
    const value = item.values[field.id];
    const set = (next: FieldValue | null) => void actions.setField([item], field, next);
    const typed = field.dataType === "TEXT" || field.dataType === "NUMBER";
    const editable = editFields && hasEditor(field);
    const place = placed(field.id, !!valueText(schema, field, value), editable);
    const text = valueText(schema, field, value);
    const withEditor = (trigger: ReactNode) =>
      field.dataType === "DATE" ? (
        <DatePicker
          label={field.name}
          value={value?.kind === "date" ? value.date : null}
          onChange={(d) => set(d ? { kind: "date", date: d } : null)}
          open={place.open}
          onOpenChange={place.onOpenChange}
          trigger={trigger}
        />
      ) : (
        <OptionPicker
          schema={schema}
          field={field}
          value={value}
          onChange={set}
          open={place.open}
          onOpenChange={place.onOpenChange}
          trigger={trigger}
        />
      );
    if (typed && place.open) {
      rows.push(
        <PropertyRow key={field.id} label={field.name}>
          <InlineValueInput
            field={field}
            value={value}
            onCommit={set}
            onDone={() => place.onOpenChange(false)}
            className="-my-1 h-7 text-ui"
          />
        </PropertyRow>,
      );
      continue;
    }
    if (place.row)
      rows.push(
        <PropertyRow
          key={field.id}
          label={field.name}
          edit={
            editable &&
            (typed ? (
              <RowTrigger
                aria-label={`Edit ${field.name}: ${text}`}
                onClick={() => place.onOpenChange(true)}
              />
            ) : (
              withEditor(<RowTrigger aria-label={`Edit ${field.name}: ${text}`} />)
            ))
          }
        >
          {text ? (
            <FieldText field={field} item={item} schema={schema} />
          ) : (
            <span className="text-(--color-fg-faint)">None</span>
          )}
        </PropertyRow>,
      );
    if (place.add) {
      const button = typed ? (
        <AddButton key={field.id} icon={Plus} onClick={() => place.onOpenChange(true)}>
          {field.name}
        </AddButton>
      ) : (
        <span key={field.id} className="contents">
          {withEditor(<AddButton icon={Plus}>{field.name}</AddButton>)}
        </span>
      );
      adds.push(button);
    }
  }

  const contentRow = (kind: ContentKind, hasValue: boolean, children: ReactNode) => {
    const place = placed(kind, hasValue, editContent);
    const picker = (trigger: ReactNode) => (
      <ContentPicker
        key={kind}
        kind={kind}
        contents={[c]}
        open={place.open}
        onOpenChange={place.onOpenChange}
        onAssignees={(add, remove) => void actions.editAssignees(c, add, remove)}
        onLabels={(add, remove) => void actions.editLabels(c, add, remove)}
        onMilestone={(next) => void actions.setMilestone(c, next)}
        trigger={trigger}
      />
    );
    if (place.row)
      rows.push(
        <PropertyRow
          key={kind}
          label={NAMES[kind]}
          edit={editContent && picker(<RowTrigger aria-label={`Edit ${kind}`} />)}
        >
          {hasValue ? children : <span className="text-(--color-fg-faint)">None</span>}
        </PropertyRow>,
      );
    if (place.add) adds.push(picker(<AddButton icon={Plus}>{NAMES[kind]}</AddButton>));
  };

  contentRow(
    "assignees",
    c.assignees.length > 0,
    <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
      {c.assignees.map((a) => (
        <ProfileLink
          key={a.login}
          login={a.login}
          className={cn(LINK, "inline-flex min-w-0 items-center gap-1.5")}
        >
          <Avatar login={a.login} avatarUrl={a.avatarUrl} size="sm" />
          <span className="truncate">{a.login}</span>
        </ProfileLink>
      ))}
    </span>,
  );
  if (isRepoItem) {
    contentRow(
      "labels",
      c.labels.length > 0,
      <span className="flex min-w-0 flex-wrap gap-1">
        {c.labels.map((l) => (
          <LabelPill key={l.id} label={l} size="xs" />
        ))}
        {c.moreLabels > 0 && (
          <span className="text-caption text-muted-foreground">and {c.moreLabels} more</span>
        )}
      </span>,
    );
    contentRow(
      "milestone",
      !!c.milestone,
      <>
        <span className="inline-flex size-4 shrink-0 items-center justify-center">
          <Flag aria-hidden className="size-3 text-(--color-fg-faint)" />
        </span>
        <span className="min-w-0 [overflow-wrap:anywhere]">{c.milestone?.title}</span>
      </>,
    );
  }
  if (c.repository)
    rows.push(
      <PropertyRow key="repository" label="Repository">
        <RepoMark repo={c.repository.nameWithOwner} size="sm" />
        <Link
          to="/$owner/$repo"
          params={{ owner: c.repository.owner, repo: c.repository.name }}
          className={cn(LINK, "truncate")}
        >
          {c.repository.nameWithOwner}
        </Link>
      </PropertyRow>,
    );
  const elsewhere = memberships.filter((m) => m.project.id !== meta.id);
  if (elsewhere.length)
    rows.push(
      <PropertyRow key="elsewhere" label="Also in">
        <span className="flex min-w-0 flex-1 flex-col gap-1.5">
          {elsewhere.map((m) => (
            <span key={m.itemId} className="flex min-w-0 items-center gap-1.5">
              {m.statusField && (
                <ProjectStatusIcon field={m.statusField} optionId={m.statusOptionId ?? undefined} />
              )}
              <Link
                to="/projects/$kind/$login/$number"
                params={{
                  kind: m.project.owner.__typename === "Organization" ? "orgs" : "users",
                  login: m.project.owner.login,
                  number: String(m.project.number),
                }}
                search={{ item: m.itemId } as never}
                className={cn(LINK, "truncate")}
              >
                {m.project.title}
              </Link>
            </span>
          ))}
        </span>
      </PropertyRow>,
    );

  if (!rows.length && !adds.length) return null;
  return (
    <div className="flex flex-col gap-1">
      {rows.length > 0 && <div className="flex flex-col">{rows}</div>}
      {adds.length > 0 && (
        <section aria-label="Add a property" className="-mx-2 flex flex-wrap gap-0.5">
          {adds}
        </section>
      )}
    </div>
  );
}
