/**
 * One editor for the whole canvas: chips, glyphs and shortcuts open it
 * anchored where they were, for one item or the selection. Mounting a picker
 * per chip would cost thousands of popovers on a big project.
 *
 * The pickers stay mounted and only toggle `open`: the app's Popover closes
 * itself when it unmounts while open (so overlays don't outlive a hidden tab),
 * and a popover that mounted already open would close on StrictMode's replay.
 */
import { createContext, useCallback, useContext, useMemo, useRef } from "react";
import { Avatar } from "@/app/components/ui/avatar";
import { type PickerItem, SidebarPicker } from "@/app/features/pulls/components/SidebarPicker";
import { useRepoPickers } from "../data/queries";
import type { Field, FieldValue, Item, ItemContent } from "../data/types";
import type { ProjectSchema } from "../model/schema";
import { DatePicker, InlineValueInput, useFieldOptions } from "./fields";
import type { EditTarget } from "./ItemRow";

export interface EditorRequest {
  items: Item[];
  target: EditTarget;
  rect: DOMRect;
}

type Rect = { left: number; top: number; width: number; height: number };
const NO_RECT: Rect = { left: -9999, top: -9999, width: 0, height: 0 };

/** Focuses the row (or card) the editor opened from. */
const ReturnFocus = createContext<() => void>(() => {});

/**
 * The invisible element a picker opens from. PopoverTrigger asChild hands it
 * a ref and trigger props, which must land on the DOM node or the popover has
 * no reference to position against. Radix returns focus to it on close; it
 * passes that straight on to the origin row, so focus always lands somewhere
 * visible.
 */
function Anchor({
  rect,
  ref,
  ...props
}: { rect: Rect; ref?: React.Ref<HTMLSpanElement> } & React.HTMLAttributes<HTMLSpanElement>) {
  const returnFocus = useContext(ReturnFocus);
  return (
    <span
      ref={ref}
      {...props}
      onFocus={returnFocus}
      aria-hidden
      tabIndex={-1}
      className="pointer-events-none fixed"
      style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }}
    />
  );
}

type ContentSetters = {
  onSetAssignees: (content: ItemContent, next: { login: string; avatarUrl: string }[]) => void;
  onSetLabels: (content: ItemContent, next: ItemContent["labels"]) => void;
  onSetMilestone: (
    content: ItemContent,
    next: { id: string; title: string; dueOn: string | null; number: number } | null,
  ) => void;
};

export function EditorHost({
  request,
  schema,
  onClose,
  onSetField,
  ...setters
}: {
  request: EditorRequest | null;
  schema: ProjectSchema;
  onClose: () => void;
  onSetField: (items: Item[], field: Field, value: FieldValue | null) => void;
} & ContentSetters) {
  const target = request?.target;
  const field = target?.kind === "field" ? (schema.byId.get(target.fieldId) ?? null) : null;
  const kind: "option" | "date" | "inline" | "content" | null = !request
    ? null
    : field
      ? field.dataType === "SINGLE_SELECT" || field.dataType === "ITERATION"
        ? "option"
        : field.dataType === "DATE"
          ? "date"
          : "inline"
      : target?.kind === "field"
        ? null
        : "content";
  const rect = request?.rect ?? NO_RECT;
  const items = request?.items ?? [];
  // The origin outlives the request: focus returns after it has cleared.
  const origin = useRef<string | null>(null);
  if (items[0]) origin.current = items[0].id;
  const returnFocus = useCallback(() => {
    const id = origin.current;
    if (!id) return;
    document.querySelector<HTMLElement>(`[data-item-link="${CSS.escape(id)}"]`)?.focus();
  }, []);
  const values = field ? items.map((i) => i.values[field.id]) : [];
  const shared =
    values.length && values.every((v) => JSON.stringify(v) === JSON.stringify(values[0]))
      ? values[0]
      : undefined;
  return (
    <ReturnFocus value={returnFocus}>
      <OptionHost
        open={kind === "option"}
        schema={schema}
        field={kind === "option" ? field : null}
        items={items}
        shared={shared}
        rect={rect}
        onClose={onClose}
        onChange={(v) => field && onSetField(items, field, v)}
      />
      <DatePicker
        label={field?.name ?? "Date"}
        value={kind === "date" && shared?.kind === "date" ? shared.date : null}
        open={kind === "date"}
        onOpenChange={(o) => !o && onClose()}
        onChange={(d) => field && onSetField(items, field, d ? { kind: "date", date: d } : null)}
        trigger={<Anchor rect={kind === "date" ? rect : NO_RECT} />}
      />
      {kind === "inline" && field && (
        // Number / text: an inline input over the chip (same slot, no reflow). Not a popover.
        <div
          key={`${items.map((i) => i.id).join(",")}:${field.id}`}
          className="fixed z-50"
          style={{
            left: rect.left,
            top: rect.top + (rect.height - 24) / 2,
            width: Math.max(rect.width, 72),
          }}
        >
          <InlineValueInput
            field={field}
            value={shared}
            onCommit={(v) => onSetField(items, field, v)}
            onDone={() => {
              onClose();
              returnFocus();
            }}
            className="bg-popover shadow-md"
          />
        </div>
      )}
      <ContentHost
        open={kind === "content"}
        item={kind === "content" ? (items[0] ?? null) : null}
        target={kind === "content" ? (target ?? null) : null}
        rect={rect}
        onClose={onClose}
        {...setters}
      />
    </ReturnFocus>
  );
}

const PLACEHOLDER_FIELD: Field = { id: "", name: "", dataType: "TEXT" };

function OptionHost({
  open,
  schema,
  field,
  items,
  shared,
  rect,
  onClose,
  onChange,
}: {
  open: boolean;
  schema: ProjectSchema;
  field: Field | null;
  items: Item[];
  shared: FieldValue | undefined;
  rect: Rect;
  onClose: () => void;
  onChange: (v: FieldValue | null) => void;
}) {
  const options = useFieldOptions(schema, field ?? PLACEHOLDER_FIELD);
  const selected = useMemo(() => {
    const id =
      shared?.kind === "option"
        ? shared.optionId
        : shared?.kind === "iteration"
          ? shared.iterationId
          : null;
    return new Set(id ? [id] : []);
  }, [shared]);
  const mixed = useMemo(() => {
    if (!field || items.length < 2 || shared) return undefined;
    return new Set(
      items
        .map((i) => i.values[field.id])
        .map((v) =>
          v?.kind === "option" ? v.optionId : v?.kind === "iteration" ? v.iterationId : null,
        )
        .filter((x): x is string => !!x),
    );
  }, [field, items, shared]);
  return (
    <SidebarPicker
      title={field ? `Set ${field.name}` : "Set value"}
      ariaLabel={field ? `Set ${field.name}` : "Set value"}
      placeholder={field ? `${field.name}…` : "Filter…"}
      items={options}
      selectedIds={selected}
      mixedIds={mixed}
      closeOnSelect
      quickKeys
      align="start"
      open={open}
      onOpenChange={(o) => !o && onClose()}
      trigger={<Anchor rect={open ? rect : NO_RECT} />}
      onToggle={(id, next) => {
        if (!field) return;
        if (!next) return onChange(null);
        onChange(
          field.dataType === "ITERATION"
            ? { kind: "iteration", iterationId: id }
            : { kind: "option", optionId: id },
        );
      }}
    />
  );
}

/** Assignees, labels, milestone: from the item's repository. */
function ContentHost({
  open,
  item,
  target,
  rect,
  onClose,
  onSetAssignees,
  onSetLabels,
  onSetMilestone,
}: {
  open: boolean;
  item: Item | null;
  target: EditTarget | null;
  rect: Rect;
  onClose: () => void;
} & ContentSetters) {
  const c = item?.content;
  const repo = useRepoPickers(open ? c?.repository?.nameWithOwner : null);
  const kind = target?.kind;
  const items: PickerItem[] = useMemo(() => {
    const data = repo.data;
    if (!data) return [];
    if (kind === "assignees")
      return data.people.map((p) => ({
        id: p.login,
        label: p.login,
        icon: <Avatar login={p.login} avatarUrl={p.avatarUrl} size="sm" />,
      }));
    if (kind === "labels")
      return data.labels.map((l) => ({ id: l.name, label: l.name, color: l.color }));
    return data.milestones.map((m) => ({ id: m.id, label: m.title }));
  }, [repo.data, kind]);
  const selected = useMemo(
    () =>
      new Set(
        !c
          ? []
          : kind === "assignees"
            ? c.assignees.map((a) => a.login)
            : kind === "labels"
              ? c.labels.map((l) => l.name)
              : c.milestone
                ? [c.milestone.id]
                : [],
      ),
    [c, kind],
  );
  const title =
    kind === "assignees" ? "Assign people" : kind === "labels" ? "Apply labels" : "Set milestone";
  return (
    <SidebarPicker
      title={title}
      ariaLabel={title}
      items={items}
      selectedIds={selected}
      loading={open && repo.isPending && !!c?.repository}
      emptyText={c?.repository ? "No matches" : "Drafts have no repository"}
      open={open}
      onOpenChange={(o) => !o && onClose()}
      closeOnSelect={kind === "milestone"}
      align="start"
      trigger={<Anchor rect={open ? rect : NO_RECT} />}
      onToggle={(id, next) => {
        if (!c) return;
        if (kind === "assignees") {
          const person = repo.data?.people.find((p) => p.login === id);
          onSetAssignees(
            c,
            next
              ? [...c.assignees, { login: id, avatarUrl: person?.avatarUrl ?? "" }]
              : c.assignees.filter((a) => a.login !== id),
          );
        } else if (kind === "labels") {
          const label = repo.data?.labels.find((l) => l.name === id);
          onSetLabels(
            c,
            next && label ? [...c.labels, label] : c.labels.filter((l) => l.name !== id),
          );
        } else {
          const m = repo.data?.milestones.find((x) => x.id === id);
          onSetMilestone(c, next && m ? m : null);
        }
      }}
    />
  );
}
