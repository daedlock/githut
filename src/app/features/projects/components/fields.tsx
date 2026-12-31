/**
 * Field values and their editors (docs/design/projects.md §4, §6.2). The same
 * editors back row chips, board cards, the item panel and the bulk bar.
 */
import { CalendarDays, CircleChevronDown, Hash, ListChecks, Repeat2, Type } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/app/components/ui/button";
import { Calendar } from "@/app/components/ui/calendar";
import { Input } from "@/app/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/app/components/ui/popover";
import { type PickerItem, SidebarPicker } from "@/app/features/pulls/components/SidebarPicker";
import { cn } from "@/app/lib/cn";
import type { Field, FieldValue, Item } from "../data/types";
import { localDay } from "../model/filter";
import { iterationRangeLabel } from "../model/grouping";
import { iterationPhase, type ProjectSchema } from "../model/schema";
import { OptionDot, PriorityIcon, ProjectStatusIcon } from "./glyphs";

export const fmtDate = (iso: string, withYear = false) =>
  new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });

/** Today where the reader is, not in UTC. */
export const todayIso = () => localDay();

/** The leading glyph for a select option, by what the field means. */
export function OptionGlyph({
  schema,
  field,
  optionId,
}: {
  schema: ProjectSchema;
  field: Field;
  optionId: string | undefined;
}) {
  if (field.id === schema.status?.id)
    return <ProjectStatusIcon field={field} optionId={optionId} />;
  if (field.id === schema.priority?.id) return <PriorityIcon field={field} optionId={optionId} />;
  const color = field.options?.find((o) => o.id === optionId)?.color;
  return (
    <span className="inline-flex size-4 items-center justify-center">
      <OptionDot color={optionId ? color : null} className={cn(!optionId && "opacity-40")} />
    </span>
  );
}

const optionNames = (field: Field, ids: string[]) =>
  (field.options ?? [])
    .filter((o) => ids.includes(o.id))
    .map((o) => o.name)
    .join(", ");

/** Text of a value for chips, tooltips and accessible names. */
export function valueText(schema: ProjectSchema, field: Field, value: FieldValue | undefined) {
  if (!value) return "";
  switch (value.kind) {
    case "option":
      return schema.optionById.get(value.optionId)?.option.name ?? "";
    case "iteration":
      return schema.iterationById.get(value.iterationId)?.iteration.title ?? "";
    case "date":
      return fmtDate(value.date);
    case "number":
      return String(value.number);
    case "text":
      return value.text;
    case "options":
      return optionNames(field, value.optionIds);
  }
  return field.name;
}

export const fieldIcon = (field: Field) =>
  field.dataType === "ITERATION"
    ? Repeat2
    : field.dataType === "DATE"
      ? CalendarDays
      : field.dataType === "NUMBER"
        ? Hash
        : field.dataType === "SINGLE_SELECT"
          ? CircleChevronDown
          : field.dataType === "MULTI_SELECT"
            ? ListChecks
            : Type;

/** Picker items for a single-select or iteration field. */
export function useFieldOptions(schema: ProjectSchema, field: Field): PickerItem[] {
  return useMemo(() => {
    if (field.dataType === "SINGLE_SELECT")
      return (field.options ?? []).map((o) => ({
        id: o.id,
        label: o.name,
        description: o.description ?? null,
        icon: <OptionGlyph schema={schema} field={field} optionId={o.id} />,
      }));
    if (field.dataType === "ITERATION") {
      const open = [...(field.configuration?.iterations ?? [])].sort((a, b) =>
        a.startDate.localeCompare(b.startDate),
      );
      const done = [...(field.configuration?.completedIterations ?? [])].sort((a, b) =>
        b.startDate.localeCompare(a.startDate),
      );
      return [...open, ...done].map((it) => {
        const phase = iterationPhase(field, it.id);
        return {
          id: it.id,
          label: phase ? `${it.title} · ${phase[0]!.toUpperCase()}${phase.slice(1)}` : it.title,
          description: iterationRangeLabel(it.startDate, it.duration),
          icon: <Repeat2 className="size-3.5 text-(--color-fg-faint)" />,
          group: open.includes(it) ? undefined : "Completed",
        };
      });
    }
    return [];
  }, [schema, field]);
}

/** Single-select / iteration editor. */
export function OptionPicker({
  schema,
  field,
  value,
  mixedIds,
  onChange,
  trigger,
  open,
  onOpenChange,
  disabled,
  align = "start",
}: {
  schema: ProjectSchema;
  field: Field;
  value: FieldValue | undefined;
  mixedIds?: ReadonlySet<string>;
  onChange: (value: FieldValue | null) => void;
  trigger: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  disabled?: boolean;
  align?: "start" | "end" | "center";
}) {
  const items = useFieldOptions(schema, field);
  const selected = useMemo(() => {
    const id =
      value?.kind === "option"
        ? value.optionId
        : value?.kind === "iteration"
          ? value.iterationId
          : null;
    return new Set(id ? [id] : []);
  }, [value]);
  return (
    <SidebarPicker
      title={`Set ${field.name}`}
      ariaLabel={`Set ${field.name}`}
      placeholder={`${field.name}…`}
      items={items}
      emptyText={
        items.length === 0
          ? `${field.name} has no values yet. Add them in Project settings.`
          : undefined
      }
      selectedIds={selected}
      mixedIds={mixedIds}
      closeOnSelect
      quickKeys
      align={align}
      open={open}
      onOpenChange={onOpenChange}
      disabled={disabled}
      trigger={trigger}
      onToggle={(id, next) => {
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

/** Date editor: one month, Today and Clear. */
export function DatePicker({
  label,
  value,
  onChange,
  trigger,
  open,
  onOpenChange,
  disabled,
}: {
  label: string;
  value: string | null;
  onChange: (date: string | null) => void;
  trigger: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  disabled?: boolean;
}) {
  const [internal, setInternal] = useState(false);
  const isOpen = (open ?? internal) && !disabled;
  const set = (next: boolean) => {
    setInternal(next);
    onOpenChange?.(next);
  };
  const selected = value ? new Date(`${value.slice(0, 10)}T00:00:00`) : undefined;
  return (
    <Popover open={isOpen} onOpenChange={set}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent align="start" sideOffset={4} className="w-auto p-0" aria-label={label}>
        <Calendar
          mode="single"
          selected={selected}
          defaultMonth={selected}
          onSelect={(d) => {
            if (!d) return;
            const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
            onChange(iso);
            set(false);
          }}
        />
        <div className="flex items-center justify-between gap-2 border-t border-border px-2 py-1.5">
          <Button
            variant="ghost"
            size="xs"
            onClick={() => {
              onChange(todayIso());
              set(false);
            }}
          >
            Today
          </Button>
          <Button
            variant="ghost"
            size="xs"
            disabled={!value}
            onClick={() => {
              onChange(null);
              set(false);
            }}
          >
            Clear
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Inline number/text editor that replaces its trigger in place. ↵/blur saves, Esc reverts. */
export function InlineValueInput({
  field,
  value,
  onCommit,
  onDone,
  className,
}: {
  field: Field;
  value: FieldValue | undefined;
  onCommit: (value: FieldValue | null) => void;
  onDone: () => void;
  className?: string;
}) {
  const initial =
    value?.kind === "number" ? String(value.number) : value?.kind === "text" ? value.text : "";
  const [draft, setDraft] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const [invalid, setInvalid] = useState(false);
  const commit = (leaving: boolean) => {
    if (done.current) return;
    const t = draft.trim();
    if (field.dataType === "NUMBER" && t && !Number.isFinite(Number(t))) {
      if (!leaving) return setInvalid(true);
      toast.error(`“${t}” isn't a number, so ${field.name} wasn't changed.`);
      done.current = true;
      return onDone();
    }
    done.current = true;
    if (t !== initial.trim()) {
      if (!t) onCommit(null);
      else if (field.dataType === "NUMBER") onCommit({ kind: "number", number: Number(t) });
      else onCommit({ kind: "text", text: t });
    }
    onDone();
  };
  return (
    <Input
      ref={ref}
      aria-label={field.name}
      inputMode={field.dataType === "NUMBER" ? "decimal" : undefined}
      value={draft}
      aria-invalid={invalid || undefined}
      onChange={(e) => {
        setDraft(e.target.value);
        setInvalid(false);
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") commit(false);
        if (e.key === "Escape") {
          done.current = true;
          onDone();
        }
      }}
      onBlur={() => commit(true)}
      onClick={(e) => e.stopPropagation()}
      className={cn("h-6 text-caption tabular-nums", className)}
    />
  );
}

/** Compact property chip for rows and cards: glyph + value, opens its editor. */
export function chipContent(
  schema: ProjectSchema,
  field: Field,
  item: Item,
): { icon: ReactNode; text: string; tone?: string } | null {
  const value = item.values[field.id];
  if (!value) return null;
  switch (value.kind) {
    case "option": {
      const opt = schema.optionById.get(value.optionId)?.option;
      if (!opt) return null;
      return {
        icon: <OptionGlyph schema={schema} field={field} optionId={value.optionId} />,
        text: opt.name,
      };
    }
    case "iteration": {
      const it = schema.iterationById.get(value.iterationId)?.iteration;
      if (!it) return null;
      return { icon: <Repeat2 className="size-3 text-(--color-fg-faint)" />, text: it.title };
    }
    case "date": {
      const overdue =
        field.id === schema.target?.id &&
        value.date.slice(0, 10) < todayIso() &&
        item.content.state !== "CLOSED" &&
        item.content.state !== "MERGED";
      return {
        icon: <CalendarDays className="size-3 text-(--color-fg-faint)" />,
        text: fmtDate(value.date),
        tone: overdue ? "text-destructive" : undefined,
      };
    }
    case "number":
      return {
        icon: <Hash className="size-3 text-(--color-fg-faint)" />,
        text: String(value.number),
      };
    case "options": {
      const text = optionNames(field, value.optionIds);
      return text
        ? { icon: <ListChecks className="size-3 text-(--color-fg-faint)" />, text }
        : null;
    }
    case "text":
      return value.text
        ? { icon: <Type className="size-3 text-(--color-fg-faint)" />, text: value.text }
        : null;
  }
}
