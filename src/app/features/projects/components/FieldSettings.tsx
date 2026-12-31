/** Settings → Fields: names, options and iterations (docs/design/projects.md §8). */
import { useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, ChevronRight, Plus, Trash2, X } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/app/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu";
import { FieldLegend, FieldSet } from "@/app/components/ui/field";
import { Input } from "@/app/components/ui/input";
import { type PickerItem, SidebarPicker } from "@/app/features/pulls/components/SidebarPicker";
import { TipButton } from "@/app/features/pulls/components/TipButton";
import { cn } from "@/app/lib/cn";
import * as api from "../data/api";
import { allIterations, NEW_ID, saveIterations, saveOptions } from "../data/fieldWrites";
import { type ItemsData, projectKeys } from "../data/queries";
import type { Field, Item, Iteration, OptionColor, ProjectMeta, SelectOption } from "../data/types";
import { iterationRangeLabel } from "../model/grouping";
import type { ProjectSchema } from "../model/schema";
import { DatePicker, fieldIcon, todayIso } from "./fields";
import { OptionDot } from "./glyphs";
import type { SettingsWrite } from "./ProjectSettings";
import type { ConfirmRequest } from "./ProjectStates";

const COLORS: OptionColor[] = [
  "GRAY",
  "BLUE",
  "GREEN",
  "YELLOW",
  "ORANGE",
  "RED",
  "PINK",
  "PURPLE",
];

const TYPES = {
  SINGLE_SELECT: "Single select",
  TEXT: "Text",
  NUMBER: "Number",
  DATE: "Date",
  ITERATION: "Iteration",
} as const;
type NewType = keyof typeof TYPES;

const hoverOnly =
  "flex shrink-0 items-center opacity-0 transition-opacity duration-120 group-hover:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100";

export function FieldSettings({
  meta,
  metaKey,
  schema,
  disabled,
  write,
  saved,
  confirm,
}: {
  meta: ProjectMeta;
  metaKey: readonly unknown[];
  schema: ProjectSchema;
  disabled: boolean;
  write: SettingsWrite;
  saved: (key: string) => ReactNode;
  confirm: (r: ConfirmRequest) => void;
}) {
  const qc = useQueryClient();
  const [openId, setOpenId] = useState<string | null>(null);
  const withFields = (fn: (fields: Field[]) => Field[]) => (m: ProjectMeta) => ({
    ...m,
    fields: fn(m.fields),
  });
  /** "12 items use it. " — archived items count too once their list has loaded. */
  const used = (test: (i: Item) => boolean) => {
    const n = [false, true]
      .flatMap((a) => qc.getQueryData<ItemsData>(projectKeys.items(meta.id, a))?.items ?? [])
      .filter(test).length;
    return n ? `${n} ${n === 1 ? "item uses" : "items use"} it and will lose it. ` : "";
  };

  return (
    <FieldSet className="min-w-0">
      <FieldLegend>Fields</FieldLegend>
      {!schema.custom.length && (
        <p className="text-ui text-muted-foreground">This project has no fields of its own yet.</p>
      )}
      <div className="-mx-2 flex flex-col">
        {schema.custom.map((f) => {
          const Icon = fieldIcon(f);
          const list = f.options ?? (f.dataType === "ITERATION" ? allIterations(f) : null);
          const expanded = openId === f.id;
          return (
            <div key={f.id}>
              <div className="group flex h-9 items-center gap-2 rounded-md px-2 hover:bg-muted">
                {list ? (
                  <TipButton
                    icon={ChevronRight}
                    label={expanded ? `Hide ${f.name} values` : `Edit ${f.name} values`}
                    aria-expanded={expanded}
                    className="-mx-1"
                    iconClassName={cn("transition-transform duration-120", expanded && "rotate-90")}
                    onClick={() => setOpenId(expanded ? null : f.id)}
                  />
                ) : (
                  <span className="-mx-1 size-6 shrink-0" />
                )}
                <Icon className="size-3.5 shrink-0 text-(--color-fg-faint)" aria-hidden />
                <InlineName
                  label={`Name of ${f.name}`}
                  value={f.name}
                  disabled={disabled}
                  onSave={(name) =>
                    void write(f.id, "Couldn't rename the field", {
                      apply: withFields((fs) =>
                        fs.map((x) => (x.id === f.id ? { ...x, name } : x)),
                      ),
                      send: () => api.updateField(f.id, { name }),
                    })
                  }
                />
                {saved(f.id)}
                <span className="shrink-0 text-caption tabular-nums text-muted-foreground">
                  {TYPES[f.dataType as NewType] ?? "Edit on GitHub"}
                  {list && `, ${list.length}`}
                </span>
                {!disabled && (
                  <span className={hoverOnly}>
                    <TipButton
                      icon={Trash2}
                      label={`Delete ${f.name}`}
                      onClick={() =>
                        confirm({
                          title: `Delete the field “${f.name}”?`,
                          body: `${used((i) => !!i.values[f.id])}Its values can't be brought back.`,
                          action: "Delete field",
                          destructive: true,
                          run: async () => {
                            await api.deleteField(f.id);
                            await qc.invalidateQueries({ queryKey: metaKey });
                          },
                        })
                      }
                    />
                  </span>
                )}
              </div>
              {expanded && f.options && (
                <Options
                  key={JSON.stringify(f.options)}
                  options={f.options}
                  disabled={disabled}
                  onChange={(after) =>
                    write(f.id, "Couldn't save the options", {
                      send: () => saveOptions(qc, metaKey, f, after),
                    })
                  }
                  onDelete={(o, after) =>
                    confirm({
                      title: `Delete the option “${o.name}”?`,
                      body: `${used((i) => {
                        const v = i.values[f.id];
                        return v?.kind === "option" && v.optionId === o.id;
                      })}This can't be undone.`,
                      action: "Delete option",
                      destructive: true,
                      run: () => saveOptions(qc, metaKey, f, after),
                    })
                  }
                />
              )}
              {expanded && f.dataType === "ITERATION" && (
                <Iterations
                  field={f}
                  disabled={disabled}
                  onChange={(after) =>
                    write(f.id, "Couldn't save the iterations", {
                      send: () => saveIterations(qc, metaKey, f, after),
                    })
                  }
                  onDelete={(it, after) =>
                    confirm({
                      title: `Delete “${it.title}”?`,
                      body: `${used((i) => {
                        const v = i.values[f.id];
                        return v?.kind === "iteration" && v.iterationId === it.id;
                      })}This can't be undone.`,
                      action: "Delete iteration",
                      destructive: true,
                      run: () => saveIterations(qc, metaKey, f, after),
                    })
                  }
                />
              )}
            </div>
          );
        })}
      </div>
      {!disabled && (
        <NewField
          onCreate={(name, type) =>
            write("add", "Couldn't create the field", {
              send: async () => {
                const f = await api.createField(meta.id, name, type);
                await qc.invalidateQueries({ queryKey: metaKey });
                if (type === "SINGLE_SELECT" || type === "ITERATION") setOpenId(f.id);
              },
            })
          }
        />
      )}
    </FieldSet>
  );
}

function NewField({ onCreate }: { onCreate: (name: string, type: NewType) => Promise<boolean> }) {
  const [draft, setDraft] = useState<{ name: string; type: NewType } | null>(null);
  const [busy, setBusy] = useState(false);
  if (!draft)
    return (
      <Button
        variant="ghost"
        size="sm"
        className="-ml-2 self-start text-muted-foreground"
        onClick={() => setDraft({ name: "", type: "SINGLE_SELECT" })}
      >
        <Plus data-icon="inline-start" />
        New field
      </Button>
    );
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        const name = draft.name.trim();
        if (!name || busy) return;
        setBusy(true);
        // A failed create keeps the name, ready for another try.
        if (await onCreate(name, draft.type)) setDraft(null);
        setBusy(false);
      }}
    >
      <Input
        autoFocus
        aria-label="Field name"
        placeholder="Field name"
        value={draft.name}
        onChange={(e) => setDraft({ ...draft, name: e.target.value })}
        className="h-8 min-w-0 flex-1 text-ui"
      />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" aria-label={`Type: ${TYPES[draft.type]}`}>
            {TYPES[draft.type]}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuRadioGroup
            value={draft.type}
            onValueChange={(t) => setDraft({ ...draft, type: t as NewType })}
          >
            {Object.entries(TYPES).map(([value, label]) => (
              <DropdownMenuRadioItem key={value} value={value}>
                {label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <Button type="submit" disabled={!draft.name.trim() || busy}>
        {busy ? "Creating…" : "Create"}
      </Button>
      <TipButton icon={X} label="Cancel" onClick={() => setDraft(null)} />
    </form>
  );
}

/** Reads as text; edits in place. ↵ or leaving saves, Esc reverts. */
function InlineName({
  label,
  value,
  disabled,
  onSave,
}: {
  label: string;
  value: string;
  disabled: boolean;
  onSave: (v: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const cancelled = useRef(false);
  useEffect(() => setDraft(value), [value]);
  if (disabled) return <span className="min-w-0 flex-1 truncate px-1 text-ui">{value}</span>;
  return (
    <input
      aria-label={label}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        const next = draft.trim();
        if (cancelled.current || !next) setDraft(value);
        else if (next !== value) onSave(next);
        cancelled.current = false;
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          // Only the edit closes, not the dialog.
          e.stopPropagation();
          e.nativeEvent.stopImmediatePropagation();
          cancelled.current = true;
          e.currentTarget.blur();
        }
      }}
      className="h-7 min-w-0 flex-1 truncate rounded-sm bg-transparent px-1 text-ui outline-none focus-visible:bg-background focus-visible:ring-1 focus-visible:ring-ring"
    />
  );
}

/** One edit at a time: the next one starts from what GitHub answered. */
function useListEdit<T>(initial: T[], onChange: (after: T[]) => Promise<boolean>) {
  const [list, setList] = useState(initial);
  const [busy, setBusy] = useState(false);
  const commit = async (after: T[]) => {
    if (busy) return;
    const before = list;
    setList(after);
    setBusy(true);
    if (!(await onChange(after))) setList(before);
    setBusy(false);
  };
  return { list, busy, commit };
}

function Options({
  options,
  disabled,
  onChange,
  onDelete,
}: {
  options: SelectOption[];
  disabled: boolean;
  onChange: (after: SelectOption[]) => Promise<boolean>;
  onDelete: (option: SelectOption, after: SelectOption[]) => void;
}) {
  const { list, busy, commit } = useListEdit(options, onChange);
  const locked = disabled || busy;
  const edit = (id: string, patch: Partial<SelectOption>) =>
    void commit(list.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const move = (i: number, by: -1 | 1) => {
    const next = [...list];
    next.splice(i + by, 0, ...next.splice(i, 1));
    void commit(next);
  };
  return (
    <div className="flex flex-col pb-2 pl-7" aria-busy={busy}>
      {list.map((o, i) => (
        <div
          key={o.id}
          className="group flex h-8 items-center gap-1 rounded-md px-1 hover:bg-muted"
        >
          <ColorPicker
            name={o.name}
            value={o.color}
            disabled={locked}
            onChange={(color) => edit(o.id, { color })}
          />
          <InlineName
            label={`Name of the option ${o.name}`}
            value={o.name}
            disabled={disabled}
            onSave={(name) => edit(o.id, { name })}
          />
          {!disabled && (
            <span className={hoverOnly}>
              <TipButton
                icon={ArrowUp}
                label={`Move ${o.name} up`}
                disabled={locked || i === 0}
                onClick={() => move(i, -1)}
              />
              <TipButton
                icon={ArrowDown}
                label={`Move ${o.name} down`}
                disabled={locked || i === list.length - 1}
                onClick={() => move(i, 1)}
              />
              <TipButton
                icon={Trash2}
                label={`Delete ${o.name}`}
                disabled={locked}
                onClick={() =>
                  onDelete(
                    o,
                    list.filter((x) => x.id !== o.id),
                  )
                }
              />
            </span>
          )}
        </div>
      ))}
      {!disabled && (
        <AddRow
          label="Add option"
          disabled={busy}
          onAdd={(name) =>
            void commit([
              ...list,
              {
                id: `${NEW_ID}${list.length}`,
                name,
                color: COLORS[list.length % COLORS.length]!,
              },
            ])
          }
        />
      )}
    </div>
  );
}

/** A name first: options are never created as "Option 4" and renamed after. */
function AddRow({
  label,
  disabled,
  onAdd,
}: {
  label: string;
  disabled: boolean;
  onAdd: (name: string) => void;
}) {
  const [name, setName] = useState("");
  return (
    <form
      className="flex h-8 items-center gap-1 rounded-md px-1"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim() || disabled) return;
        onAdd(name.trim());
        setName("");
      }}
    >
      <span className="flex size-5 shrink-0 items-center justify-center text-(--color-fg-faint)">
        <Plus aria-hidden className="size-3.5" />
      </span>
      <input
        aria-label={label}
        placeholder={label}
        value={name}
        onChange={(e) => setName(e.target.value)}
        className="h-7 min-w-0 flex-1 rounded-sm bg-transparent px-1 text-ui outline-none placeholder:text-muted-foreground focus-visible:ring-1 focus-visible:ring-ring"
      />
      {name.trim() && (
        <Button type="submit" variant="secondary" size="xs" disabled={disabled}>
          Add
        </Button>
      )}
    </form>
  );
}

function ColorPicker({
  name,
  value,
  disabled,
  onChange,
}: {
  name: string;
  value: OptionColor;
  disabled: boolean;
  onChange: (c: OptionColor) => void;
}) {
  const items: PickerItem[] = COLORS.map((c) => ({
    id: c,
    label: c[0] + c.slice(1).toLowerCase(),
    icon: <OptionDot color={c} className="size-2.5" />,
  }));
  return (
    <SidebarPicker
      title="Color"
      ariaLabel={`Color of ${name}`}
      items={items}
      selectedIds={new Set([value])}
      closeOnSelect
      quickKeys
      disabled={disabled}
      align="start"
      onToggle={(id) => onChange(id as OptionColor)}
      trigger={
        <button
          type="button"
          aria-label={`Color of ${name}: ${value.toLowerCase()}`}
          className="flex size-5 shrink-0 items-center justify-center rounded-md outline-none hover:bg-accent focus-visible:ring-1 focus-visible:ring-ring"
        >
          <OptionDot color={value} className="size-2.5" />
        </button>
      }
    />
  );
}

const addDays = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const phase = (it: Iteration) =>
  addDays(it.startDate, it.duration) <= todayIso()
    ? "Finished"
    : it.startDate <= todayIso()
      ? "Current"
      : null;

function Iterations({
  field,
  disabled,
  onChange,
  onDelete,
}: {
  field: Field;
  disabled: boolean;
  onChange: (after: Iteration[]) => Promise<boolean>;
  onDelete: (it: Iteration, after: Iteration[]) => void;
}) {
  const initial = useMemo(() => allIterations(field), [field]);
  const { list, busy, commit } = useListEdit(initial, onChange);
  const [allFinished, setAllFinished] = useState(false);
  const locked = disabled || busy;
  const edit = (id: string, patch: Partial<Iteration>) =>
    void commit(list.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const duration = field.configuration?.duration ?? 14;
  const finished = list.filter((it) => phase(it) === "Finished");
  const shown = allFinished ? list : list.filter((it) => !finished.includes(it));
  return (
    <div className="flex flex-col pb-2 pl-7" aria-busy={busy}>
      {finished.length > 0 && (
        <Button
          variant="ghost"
          size="xs"
          className="self-start text-muted-foreground"
          aria-expanded={allFinished}
          onClick={() => setAllFinished((v) => !v)}
        >
          {allFinished ? "Hide finished" : `Show ${finished.length} finished`}
        </Button>
      )}
      {shown.map((it) => (
        <div
          key={it.id}
          className="group flex h-8 items-center gap-2 rounded-md px-1 hover:bg-muted"
        >
          <InlineName
            label={`Name of ${it.title}`}
            value={it.title}
            disabled={disabled}
            onSave={(title) => edit(it.id, { title })}
          />
          <span className="shrink-0 text-caption text-muted-foreground">{phase(it)}</span>
          {disabled ? (
            <span className="shrink-0 text-caption tabular-nums text-muted-foreground">
              {iterationRangeLabel(it.startDate, it.duration)}
            </span>
          ) : (
            <>
              <DatePicker
                label={`Start of ${it.title}`}
                value={it.startDate}
                disabled={locked}
                onChange={(startDate) => startDate && edit(it.id, { startDate })}
                trigger={
                  <Button
                    variant="ghost"
                    size="xs"
                    className="tabular-nums text-muted-foreground"
                    aria-label={`${it.title}: ${iterationRangeLabel(it.startDate, it.duration)}. Change the start`}
                  >
                    {iterationRangeLabel(it.startDate, it.duration)}
                  </Button>
                }
              />
              <DaysInput
                label={`Length of ${it.title} in days`}
                value={it.duration}
                disabled={locked}
                onSave={(d) => edit(it.id, { duration: d })}
              />
              <span className={hoverOnly}>
                <TipButton
                  icon={Trash2}
                  label={`Delete ${it.title}`}
                  disabled={locked}
                  onClick={() =>
                    onDelete(
                      it,
                      list.filter((x) => x.id !== it.id),
                    )
                  }
                />
              </span>
            </>
          )}
        </div>
      ))}
      {!disabled && (
        <Button
          variant="ghost"
          size="xs"
          className="self-start text-muted-foreground"
          disabled={busy}
          onClick={() => {
            const last = list.at(-1);
            void commit([
              ...list,
              {
                id: `${NEW_ID}${list.length}`,
                title: `${field.name} ${list.length + 1}`,
                startDate: last ? addDays(last.startDate, last.duration) : todayIso(),
                duration,
              },
            ]);
          }}
        >
          <Plus data-icon="inline-start" />
          Add iteration
        </Button>
      )}
    </div>
  );
}

function DaysInput({
  label,
  value,
  disabled,
  onSave,
}: {
  label: string;
  value: number;
  disabled: boolean;
  onSave: (days: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  return (
    <span className="flex shrink-0 items-center gap-1 text-caption text-muted-foreground">
      <input
        aria-label={label}
        inputMode="numeric"
        value={draft}
        readOnly={disabled}
        onChange={(e) => setDraft(e.target.value.replace(/\D/g, "").slice(0, 3))}
        onBlur={() => {
          const n = Number(draft);
          if (n > 0 && n !== value) onSave(n);
          else setDraft(String(value));
        }}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        className="h-6 w-8 rounded-sm bg-transparent text-right tabular-nums outline-none focus-visible:bg-background focus-visible:ring-1 focus-visible:ring-ring"
      />
      days
    </span>
  );
}
