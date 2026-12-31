/** Settings → Fields: names, options and iterations (docs/design/projects.md §8). */
import { useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, ChevronRight, Plus, Trash2, X } from "lucide-react";
import { type ReactNode, useEffect, useReducer, useRef, useState } from "react";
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
import { allIterations, isNew, newId, saveIterations, saveOptions } from "../data/fieldWrites";
import {
  editEntry,
  type ListEdit,
  type ListEdits,
  listEdits,
  moveEntry,
  removeEntry,
} from "../data/listEdits";
import { patchMeta } from "../data/mutations";
import { type ItemsData, projectKeys } from "../data/queries";
import type { Field, Item, Iteration, OptionColor, ProjectMeta, SelectOption } from "../data/types";
import { inOrder } from "../data/writeQueue";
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
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  // Kept here so edits that are still saving outlive a collapsed field.
  const editing = useRef(new Map<string, unknown>());
  const editsOf = <T extends SelectOption | Iteration>(
    f: Field,
    read: (field: Field) => T[],
    save: typeof saveOptions | typeof saveIterations,
  ) => {
    const now = () => qc.getQueryData<ProjectMeta>(metaKey)?.fields.find((x) => x.id === f.id) ?? f;
    const edits =
      (editing.current.get(f.id) as ListEdits<T> | undefined) ??
      listEdits<T>({
        key: `field:${f.id}`,
        read: () => read(now()),
        save: (after) =>
          (save as (...args: [typeof qc, typeof metaKey, Field, T[]]) => Promise<void>)(
            qc,
            metaKey,
            now(),
            after,
          ),
        changed: redraw,
      });
    editing.current.set(f.id, edits);
    return edits;
  };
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
          const options =
            f.dataType === "SINGLE_SELECT"
              ? editsOf<SelectOption>(f, (x) => x.options ?? [], saveOptions)
              : null;
          const iterations =
            f.dataType === "ITERATION"
              ? editsOf<Iteration>(f, allIterations, saveIterations)
              : null;
          const list = (options ?? iterations)?.shown();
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
                  onSave={(name) => {
                    const apply = withFields((fs) =>
                      fs.map((x) => (x.id === f.id ? { ...x, name } : x)),
                    );
                    void write(f.id, "Couldn't rename the field", {
                      apply,
                      send: () =>
                        inOrder(`field:${f.id}`, async () => {
                          await api.updateField(f.id, { name });
                          // A re-read by an earlier save may have put the old name back.
                          patchMeta(qc, metaKey, apply);
                        }),
                    });
                  }}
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
              {expanded && options && (
                <Options
                  list={options.shown()}
                  busy={options.busy()}
                  disabled={disabled}
                  onEdit={(edit) =>
                    void write(f.id, "Couldn't save the options", {
                      send: () => options.run(edit),
                    })
                  }
                  onDelete={(o) =>
                    confirm({
                      title: `Delete the option “${o.name}”?`,
                      body: `${used((i) => {
                        const v = i.values[f.id];
                        return v?.kind === "option" && v.optionId === o.id;
                      })}This can't be undone.`,
                      action: "Delete option",
                      destructive: true,
                      run: () => options.run(removeEntry(o.id)),
                    })
                  }
                />
              )}
              {expanded && iterations && (
                <Iterations
                  field={f}
                  list={iterations.shown()}
                  busy={iterations.busy()}
                  disabled={disabled}
                  onEdit={(edit) =>
                    void write(f.id, "Couldn't save the iterations", {
                      send: () => iterations.run(edit),
                    })
                  }
                  onDelete={(it) =>
                    confirm({
                      title: `Delete “${it.title}”?`,
                      body: `${used((i) => {
                        const v = i.values[f.id];
                        return v?.kind === "iteration" && v.iterationId === it.id;
                      })}This can't be undone.`,
                      action: "Delete iteration",
                      destructive: true,
                      run: () => iterations.run(removeEntry(it.id)),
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

/** Text being typed. It follows the saved value, except while the input has focus. */
function useDraft(value: string) {
  const [draft, setDraft] = useState(value);
  /** The value the edit started from; null when not editing. */
  const from = useRef<string | null>(null);
  useEffect(() => {
    if (from.current === null) setDraft(value);
  }, [value]);
  return {
    draft,
    setDraft,
    start: () => {
      from.current = value;
    },
    /** Ends the edit: what was typed, or null if that is nothing new. */
    finish: () => {
      const typed = draft.trim();
      const changed = typed !== "" && typed !== (from.current ?? value);
      from.current = null;
      if (!changed) setDraft(value);
      return changed ? typed : null;
    },
    reset: () => {
      from.current = null;
      setDraft(value);
      return null;
    },
  };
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
  const { draft, setDraft, start, finish, reset } = useDraft(value);
  const cancelled = useRef(false);
  if (disabled) return <span className="min-w-0 flex-1 truncate px-1 text-ui">{value}</span>;
  return (
    <input
      aria-label={label}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onFocus={start}
      onBlur={() => {
        const next = cancelled.current ? reset() : finish();
        if (next) onSave(next);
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

function Options({
  list,
  busy,
  disabled,
  onEdit,
  onDelete,
}: {
  list: SelectOption[];
  busy: boolean;
  disabled: boolean;
  onEdit: (edit: ListEdit<SelectOption>) => void;
  onDelete: (option: SelectOption) => void;
}) {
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
            disabled={disabled || isNew(o.id)}
            onChange={(color) => onEdit(editEntry(o.id, { color }))}
          />
          <InlineName
            label={`Name of the option ${o.name}`}
            value={o.name}
            disabled={disabled || isNew(o.id)}
            onSave={(name) => onEdit(editEntry(o.id, { name }))}
          />
          {!disabled && !isNew(o.id) && (
            <span className={hoverOnly}>
              <TipButton
                icon={ArrowUp}
                label={`Move ${o.name} up`}
                disabled={i === 0}
                onClick={() => onEdit(moveEntry(o.id, -1))}
              />
              <TipButton
                icon={ArrowDown}
                label={`Move ${o.name} down`}
                disabled={i === list.length - 1}
                onClick={() => onEdit(moveEntry(o.id, 1))}
              />
              <TipButton icon={Trash2} label={`Delete ${o.name}`} onClick={() => onDelete(o)} />
            </span>
          )}
        </div>
      ))}
      {!disabled && (
        <AddRow
          label="Add option"
          onAdd={(name) => {
            const option = { id: newId(), name, color: COLORS[list.length % COLORS.length]! };
            onEdit((l) => [...l, option]);
          }}
        />
      )}
    </div>
  );
}

/** A name first: options are never created as "Option 4" and renamed after. */
function AddRow({ label, onAdd }: { label: string; onAdd: (name: string) => void }) {
  const [name, setName] = useState("");
  return (
    <form
      className="flex h-8 items-center gap-1 rounded-md px-1"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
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
        <Button type="submit" variant="secondary" size="xs">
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
  list,
  busy,
  disabled,
  onEdit,
  onDelete,
}: {
  field: Field;
  list: Iteration[];
  busy: boolean;
  disabled: boolean;
  onEdit: (edit: ListEdit<Iteration>) => void;
  onDelete: (it: Iteration) => void;
}) {
  const [allFinished, setAllFinished] = useState(false);
  // GitHub says 0 for a field that has never had an iteration.
  const duration = field.configuration?.duration || 14;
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
            disabled={disabled || isNew(it.id)}
            onSave={(title) => onEdit(editEntry(it.id, { title }))}
          />
          <span className="shrink-0 text-caption text-muted-foreground">{phase(it)}</span>
          {disabled || isNew(it.id) ? (
            <span className="shrink-0 text-caption tabular-nums text-muted-foreground">
              {iterationRangeLabel(it.startDate, it.duration)}
            </span>
          ) : (
            <>
              <DatePicker
                label={`Start of ${it.title}`}
                value={it.startDate}
                onChange={(startDate) => startDate && onEdit(editEntry(it.id, { startDate }))}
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
                onSave={(duration) => onEdit(editEntry(it.id, { duration }))}
              />
              <span className={hoverOnly}>
                <TipButton
                  icon={Trash2}
                  label={`Delete ${it.title}`}
                  onClick={() => onDelete(it)}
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
          onClick={() => {
            const last = list.at(-1);
            const next = {
              id: newId(),
              title: `${field.name} ${list.length + 1}`,
              startDate: last ? addDays(last.startDate, last.duration) : todayIso(),
              duration,
            };
            onEdit((l) => [...l, next]);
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
  onSave,
}: {
  label: string;
  value: number;
  onSave: (days: number) => void;
}) {
  const { draft, setDraft, start, finish, reset } = useDraft(String(value));
  return (
    <span className="flex shrink-0 items-center gap-1 text-caption text-muted-foreground">
      <input
        aria-label={label}
        inputMode="numeric"
        value={draft}
        onChange={(e) => setDraft(e.target.value.replace(/\D/g, "").slice(0, 3))}
        onFocus={start}
        onBlur={() => {
          const days = Number(draft) > 0 ? finish() : reset();
          if (days) onSave(Number(days));
        }}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        className="h-6 w-8 rounded-sm bg-transparent text-right tabular-nums outline-none focus-visible:bg-background focus-visible:ring-1 focus-visible:ring-ring"
      />
      days
    </span>
  );
}
