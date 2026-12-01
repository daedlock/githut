/**
 * Project settings (docs/design/projects.md §8), built like the app Settings
 * dialog: a sidebar-row nav and a scrolling pane of Field rows. Saves per
 * field, optimistically, with a quiet check when GitHub confirms.
 */
import { useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, ExternalLink, GripVertical, Plus, Trash2, X } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { RepoMark } from "@/app/components/shell/RepoMark";
import { Button } from "@/app/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/app/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu";
import {
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  Field as FormField,
} from "@/app/components/ui/field";
import { Input } from "@/app/components/ui/input";
import { SectionEmpty } from "@/app/components/ui/SectionHeader";
import { Switch } from "@/app/components/ui/switch";
import { Textarea } from "@/app/components/ui/textarea";
import { type PickerItem, SidebarPicker } from "@/app/features/pulls/components/SidebarPicker";
import type { BarNotice } from "@/app/features/repo/components/BulkActionBar";
import { cn } from "@/app/lib/cn";
import * as api from "../data/api";
import { errorText, patchMeta } from "../data/mutations";
import { useViewerRepos, useWorkflows } from "../data/queries";
import type { Field, OptionColor, ProjectMeta, SelectOption } from "../data/types";
import { iterationRangeLabel } from "../model/grouping";
import type { ProjectSchema } from "../model/schema";
import { fieldIcon } from "./fields";
import { OptionDot } from "./glyphs";
import { useConfirm } from "./ProjectStates";

const SECTIONS = [
  "General",
  "Fields",
  "Iterations",
  "Repositories",
  "Access",
  "Workflows",
  "Danger zone",
] as const;
type Section = (typeof SECTIONS)[number];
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

/** A check that fades in 120ms, holds 1.2s, fades out 120ms (§8). */
function useSaved() {
  const [saved, setSaved] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mark = (key: string) => {
    setSaved(key);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setSaved(null), 1440);
  };
  const check = (key: string) => (
    <Check
      aria-hidden
      className={cn(
        "size-3.5 text-(--color-success) transition-opacity duration-120",
        saved === key ? "opacity-100" : "opacity-0",
      )}
    />
  );
  return { mark, check };
}

export function ProjectSettingsDialog({
  open,
  onOpenChange,
  meta,
  metaKey,
  schema,
  canEdit,
  onNotify,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  meta: ProjectMeta;
  metaKey: readonly unknown[];
  schema: ProjectSchema;
  canEdit: boolean;
  onNotify: (n: Omit<BarNotice, "id">) => void;
}) {
  const [section, setSection] = useState<Section>("General");
  const qc = useQueryClient();
  const { confirm, dialog } = useConfirm();
  const saved = useSaved();
  const run = async (key: string, fn: () => Promise<unknown>, fallback: string) => {
    try {
      await fn();
      saved.mark(key);
    } catch (e) {
      onNotify({ tone: "error", message: errorText(e, fallback) });
      await qc.invalidateQueries({ queryKey: metaKey });
    }
  };
  const save = (key: string, patch: Parameters<typeof api.updateProject>[1]) => {
    patchMeta(qc, metaKey, (m) => ({ ...m, ...patch }));
    return run(key, () => api.updateProject(meta.id, patch), "Couldn't save");
  };
  const disabled = !canEdit;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[min(680px,85dvh)] w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
        <DialogHeader className="px-5 pt-4 pb-3">
          <DialogTitle>Project settings</DialogTitle>
          <DialogDescription>
            {disabled
              ? "You can view these settings. Ask a project admin to change them."
              : "Changes save to GitHub as you make them."}
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-1">
          <nav
            aria-label="Settings sections"
            className="flex w-44 shrink-0 flex-col gap-0.5 px-3 pb-3 max-sm:hidden"
          >
            {SECTIONS.map((s) => (
              <button
                key={s}
                type="button"
                aria-current={section === s ? "page" : undefined}
                onClick={() => setSection(s)}
                className={cn(
                  "flex h-7 items-center rounded-md px-2 text-left text-ui outline-none transition-colors duration-120 focus-visible:ring-1 focus-visible:ring-foreground/15",
                  section === s ? "bg-accent text-foreground" : "text-foreground/90 hover:bg-muted",
                  s === "Danger zone" && "mt-2 text-destructive",
                )}
              >
                {s}
              </button>
            ))}
          </nav>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6">
            <div className="mb-3 sm:hidden">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" aria-label={`Settings section: ${section}`}>
                    {section}
                    <ChevronDown data-icon="inline-end" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-48">
                  <DropdownMenuRadioGroup
                    value={section}
                    onValueChange={(s) => setSection(s as Section)}
                  >
                    {SECTIONS.map((s) => (
                      <DropdownMenuRadioItem
                        key={s}
                        value={s}
                        className={cn(s === "Danger zone" && "text-destructive")}
                      >
                        {s}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            {section === "General" && (
              <General
                meta={meta}
                disabled={disabled}
                save={save}
                saved={saved.check}
                confirm={confirm}
                setTemplate={(t) =>
                  run(
                    "template",
                    () => api.setTemplate(meta.id, t),
                    "Couldn't change the template setting",
                  ).then(() => patchMeta(qc, metaKey, (m) => ({ ...m, template: t })))
                }
              />
            )}
            {section === "Fields" && (
              <Fields
                meta={meta}
                metaKey={metaKey}
                schema={schema}
                disabled={disabled}
                run={run}
                saved={saved.check}
                confirm={confirm}
              />
            )}
            {section === "Iterations" && (
              <Iterations
                schema={schema}
                metaKey={metaKey}
                disabled={disabled}
                run={run}
                saved={saved.check}
              />
            )}
            {section === "Repositories" && (
              <Repositories
                meta={meta}
                metaKey={metaKey}
                disabled={disabled}
                run={run}
                confirm={confirm}
              />
            )}
            {section === "Access" && (
              <FieldSet>
                <FieldLegend>Access</FieldLegend>
                <p className="text-ui text-muted-foreground">
                  GitHub's API can change who has access but can't list collaborators, so Githut
                  doesn't show a partial list.
                </p>
                <Button variant="outline" size="sm" asChild className="self-start">
                  <a href={`${meta.url}/settings/access`} target="_blank" rel="noreferrer">
                    Manage access on GitHub
                    <ExternalLink data-icon="inline-end" />
                  </a>
                </Button>
              </FieldSet>
            )}
            {section === "Workflows" && <Workflows meta={meta} />}
            {section === "Danger zone" && (
              <FieldSet>
                <FieldLegend className="text-destructive">Danger zone</FieldLegend>
                <DangerRow
                  title={meta.closed ? "Reopen project" : "Close project"}
                  description={
                    meta.closed
                      ? "Make the project active again."
                      : "Closed projects are read-only and hidden from Open."
                  }
                  action={meta.closed ? "Reopen" : "Close"}
                  disabled={disabled}
                  onClick={() => save("closed", { closed: !meta.closed })}
                />
                <DangerRow
                  title="Delete project"
                  description="Permanently deletes the project, its views and drafts. Issues and pull requests stay in their repositories."
                  action="Delete project"
                  destructive
                  disabled={disabled}
                  onClick={async () => {
                    const ok = await confirm({
                      title: `Delete “${meta.title}”?`,
                      body: "This can't be undone. Issues and pull requests stay in their repositories.",
                      action: "Delete project",
                      destructive: true,
                    });
                    if (!ok) return;
                    await run(
                      "delete",
                      () => api.deleteProject(meta.id),
                      "Couldn't delete the project",
                    );
                    onOpenChange(false);
                    location.assign("/projects");
                  }}
                />
              </FieldSet>
            )}
          </div>
        </div>
        {dialog}
      </DialogContent>
    </Dialog>
  );
}

function DangerRow({
  title,
  description,
  action,
  destructive,
  disabled,
  onClick,
}: {
  title: string;
  description: string;
  action: string;
  destructive?: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <div className="flex items-center gap-4 rounded-lg bg-muted/60 p-3">
      <div className="min-w-0 flex-1">
        <p className="text-ui font-medium">{title}</p>
        <p className="text-ui text-muted-foreground">{description}</p>
      </div>
      <Button
        variant={destructive ? "destructive" : "outline"}
        size="sm"
        disabled={disabled}
        onClick={onClick}
      >
        {action}
      </Button>
    </div>
  );
}

/** A text input that saves on blur/↵ and shows the quiet check. */
function SavedInput({
  label,
  description,
  value,
  multiline,
  disabled,
  onSave,
  saved,
}: {
  label: string;
  description?: string;
  value: string;
  multiline?: boolean;
  disabled: boolean;
  onSave: (v: string) => void;
  saved: ReactNode;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => draft !== value && onSave(draft);
  const Comp = multiline ? Textarea : Input;
  return (
    <FormField>
      <FieldLabel className="flex items-center gap-2">
        {label}
        {saved}
      </FieldLabel>
      <Comp
        value={draft}
        disabled={disabled}
        rows={multiline ? 3 : undefined}
        onChange={(e: React.ChangeEvent<HTMLInputElement & HTMLTextAreaElement>) =>
          setDraft(e.target.value)
        }
        onBlur={commit}
        onKeyDown={(e: React.KeyboardEvent) => {
          if (e.key === "Enter" && !multiline) commit();
        }}
        className="text-ui"
      />
      {description && <FieldDescription>{description}</FieldDescription>}
    </FormField>
  );
}

function General({
  meta,
  disabled,
  save,
  saved,
  confirm,
  setTemplate,
}: {
  meta: ProjectMeta;
  disabled: boolean;
  save: (key: string, patch: Parameters<typeof api.updateProject>[1]) => Promise<void>;
  saved: (key: string) => ReactNode;
  confirm: ReturnType<typeof useConfirm>["confirm"];
  setTemplate: (t: boolean) => void;
}) {
  return (
    <FieldGroup>
      <FieldSet>
        <FieldLegend>General</FieldLegend>
        <SavedInput
          label="Title"
          value={meta.title}
          disabled={disabled}
          onSave={(title) => title.trim() && save("title", { title: title.trim() })}
          saved={saved("title")}
        />
        <SavedInput
          label="Short description"
          value={meta.shortDescription ?? ""}
          disabled={disabled}
          onSave={(shortDescription) => save("desc", { shortDescription })}
          saved={saved("desc")}
        />
        <SavedInput
          label="README"
          value={meta.readme ?? ""}
          multiline
          disabled={disabled}
          onSave={(readme) => save("readme", { readme })}
          saved={saved("readme")}
          description="Markdown. Shown on the project's Overview."
        />
      </FieldSet>
      <FieldSet>
        <FieldLegend>Visibility</FieldLegend>
        <FormField orientation="horizontal">
          <FieldContent>
            <FieldLabel className="flex items-center gap-2">Public {saved("public")}</FieldLabel>
            <FieldDescription>
              Anyone can see a public project. Items still respect their repository's permissions.
            </FieldDescription>
          </FieldContent>
          <Switch
            checked={meta.public}
            disabled={disabled}
            onCheckedChange={async (on) => {
              const ok = await confirm({
                title: on ? "Make the project public?" : "Make the project private?",
                body: on
                  ? "Anyone on the internet will be able to see this project."
                  : "Only people with access will see it.",
                action: on ? "Make public" : "Make private",
              });
              if (ok) void save("public", { public: on });
            }}
          />
        </FormField>
        <FormField orientation="horizontal">
          <FieldContent>
            <FieldLabel className="flex items-center gap-2">
              Template {saved("template")}
            </FieldLabel>
            <FieldDescription>
              Offer this project as a starting point when people in {meta.owner.login} create
              projects.
            </FieldDescription>
          </FieldContent>
          <Switch
            checked={meta.template}
            disabled={disabled || meta.owner.__typename !== "Organization"}
            onCheckedChange={setTemplate}
          />
        </FormField>
      </FieldSet>
    </FieldGroup>
  );
}

const NEW_TYPES: {
  value: "TEXT" | "NUMBER" | "DATE" | "SINGLE_SELECT" | "ITERATION";
  label: string;
}[] = [
  { value: "SINGLE_SELECT", label: "Single select" },
  { value: "TEXT", label: "Text" },
  { value: "NUMBER", label: "Number" },
  { value: "DATE", label: "Date" },
  { value: "ITERATION", label: "Iteration" },
];

function Fields({
  meta,
  metaKey,
  schema,
  disabled,
  run,
  saved,
  confirm,
}: {
  meta: ProjectMeta;
  metaKey: readonly unknown[];
  schema: ProjectSchema;
  disabled: boolean;
  run: (key: string, fn: () => Promise<unknown>, fallback: string) => Promise<void>;
  saved: (key: string) => ReactNode;
  confirm: ReturnType<typeof useConfirm>["confirm"];
}) {
  const qc = useQueryClient();
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState<{
    name: string;
    type: (typeof NEW_TYPES)[number]["value"];
  } | null>(null);
  const setFields = (fn: (fields: Field[]) => Field[]) =>
    patchMeta(qc, metaKey, (m) => ({ ...m, fields: fn(m.fields) }));
  return (
    <FieldSet>
      <FieldLegend>Fields</FieldLegend>
      <div className="flex flex-col gap-1">
        {schema.custom.map((f) => {
          const Icon = fieldIcon(f);
          const expanded = openId === f.id;
          return (
            <div key={f.id} className="rounded-lg">
              <div
                className={cn(
                  "group flex h-10 items-center gap-2 rounded-lg px-2",
                  expanded ? "bg-accent" : "hover:bg-muted",
                )}
              >
                <Icon className="size-3.5 shrink-0 text-(--color-fg-faint)" aria-hidden />
                <InlineName
                  value={f.name}
                  disabled={disabled}
                  onSave={(name) => {
                    setFields((fs) => fs.map((x) => (x.id === f.id ? { ...x, name } : x)));
                    void run(
                      f.id,
                      () => api.updateField(f.id, { name }),
                      "Couldn't rename the field",
                    );
                  }}
                />
                {saved(f.id)}
                <span className="ml-auto text-caption text-muted-foreground">
                  {NEW_TYPES.find((t) => t.value === f.dataType)?.label}
                  {f.options ? ` · ${f.options.length}` : ""}
                </span>
                {f.dataType === "SINGLE_SELECT" && (
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => setOpenId(expanded ? null : f.id)}
                    aria-expanded={expanded}
                  >
                    Options
                  </Button>
                )}
                {!disabled && (
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Delete ${f.name}`}
                    onClick={async () => {
                      const ok = await confirm({
                        title: `Delete “${f.name}”?`,
                        body: "Its values are removed from every item. This can't be undone.",
                        action: "Delete field",
                        destructive: true,
                      });
                      if (!ok) return;
                      setFields((fs) => fs.filter((x) => x.id !== f.id));
                      void run("delete", () => api.deleteField(f.id), "Couldn't delete the field");
                    }}
                  >
                    <Trash2 />
                  </Button>
                )}
              </div>
              {expanded && f.options && (
                <OptionsEditor
                  field={f}
                  disabled={disabled}
                  onChange={(options) => {
                    setFields((fs) => fs.map((x) => (x.id === f.id ? { ...x, options } : x)));
                    void run(
                      f.id,
                      () =>
                        api
                          .updateField(f.id, {
                            singleSelectOptions: options.map((o) => ({
                              ...(o.id.startsWith("new:") ? {} : { id: o.id }),
                              name: o.name,
                              color: o.color,
                              description: o.description ?? "",
                            })),
                          })
                          .then(() => qc.invalidateQueries({ queryKey: metaKey })),
                      "Couldn't save the options",
                    );
                  }}
                />
              )}
            </div>
          );
        })}
      </div>
      {!disabled &&
        (adding ? (
          <div className="flex items-center gap-2">
            <Input
              autoFocus
              aria-label="Field name"
              placeholder="Field name"
              value={adding.name}
              onChange={(e) => setAdding({ ...adding, name: e.target.value })}
              className="h-8 flex-1 text-ui"
            />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm">
                  {NEW_TYPES.find((t) => t.value === adding.type)?.label}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                {NEW_TYPES.map((t) => (
                  <DropdownMenuItem
                    key={t.value}
                    onSelect={() => setAdding({ ...adding, type: t.value })}
                  >
                    {t.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              size="sm"
              disabled={!adding.name.trim()}
              onClick={async () => {
                const name = adding.name.trim();
                const type = adding.type;
                setAdding(null);
                await run(
                  "add",
                  async () => {
                    const f = await api.createField(meta.id, name, type);
                    setFields((fs) => [...fs, f]);
                  },
                  "Couldn't create the field",
                );
              }}
            >
              Create
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Cancel"
              onClick={() => setAdding(null)}
            >
              <X />
            </Button>
          </div>
        ) : (
          <Button
            variant="ghost"
            size="sm"
            className="self-start"
            onClick={() => setAdding({ name: "", type: "SINGLE_SELECT" })}
          >
            <Plus data-icon="inline-start" />
            New field
          </Button>
        ))}
    </FieldSet>
  );
}

function InlineName({
  value,
  disabled,
  onSave,
}: {
  value: string;
  disabled: boolean;
  onSave: (v: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  if (disabled) return <span className="truncate text-ui">{value}</span>;
  return (
    <input
      aria-label="Name"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft.trim() && draft !== value && onSave(draft.trim())}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") {
          setDraft(value);
          (e.target as HTMLInputElement).blur();
        }
      }}
      className="min-w-0 flex-1 truncate rounded-sm bg-transparent px-1 text-ui outline-none focus-visible:ring-1 focus-visible:ring-foreground/15"
    />
  );
}

function OptionsEditor({
  field,
  disabled,
  onChange,
}: {
  field: Field;
  disabled: boolean;
  onChange: (options: SelectOption[]) => void;
}) {
  const [options, setOptions] = useState<SelectOption[]>(field.options ?? []);
  useEffect(() => setOptions(field.options ?? []), [field.options]);
  const commit = (next: SelectOption[]) => {
    setOptions(next);
    onChange(next);
  };
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= options.length) return;
    const next = [...options];
    [next[i], next[j]] = [next[j]!, next[i]!];
    commit(next);
  };
  return (
    <div className="flex flex-col gap-1 py-2 pl-7">
      {options.map((o, i) => (
        <div key={o.id} className="group/opt flex h-8 items-center gap-2">
          <span className="flex flex-col">
            <button
              type="button"
              aria-label={`Move ${o.name} up`}
              disabled={disabled || i === 0}
              onClick={() => move(i, -1)}
              className="text-(--color-fg-faint) hover:text-foreground disabled:opacity-30"
            >
              <GripVertical className="size-3.5" />
            </button>
          </span>
          <ColorPicker
            value={o.color}
            disabled={disabled}
            onChange={(color) => commit(options.map((x) => (x.id === o.id ? { ...x, color } : x)))}
          />
          <InlineName
            value={o.name}
            disabled={disabled}
            onSave={(name) => commit(options.map((x) => (x.id === o.id ? { ...x, name } : x)))}
          />
          {!disabled && (
            <span className="flex items-center opacity-0 transition-opacity duration-120 group-hover/opt:opacity-100 focus-within:opacity-100">
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`Move ${o.name} down`}
                disabled={i === options.length - 1}
                onClick={() => move(i, 1)}
              >
                <GripVertical />
              </Button>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`Delete ${o.name}`}
                onClick={() => commit(options.filter((x) => x.id !== o.id))}
              >
                <X />
              </Button>
            </span>
          )}
        </div>
      ))}
      {!disabled && (
        <Button
          variant="ghost"
          size="xs"
          className="self-start"
          onClick={() =>
            commit([
              ...options,
              { id: `new:${Date.now()}`, name: `Option ${options.length + 1}`, color: "GRAY" },
            ])
          }
        >
          <Plus data-icon="inline-start" />
          Add option
        </Button>
      )}
    </div>
  );
}

function ColorPicker({
  value,
  disabled,
  onChange,
}: {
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
      ariaLabel="Option color"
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
          aria-label={`Color: ${value.toLowerCase()}`}
          className="flex size-5 items-center justify-center rounded-md outline-none hover:bg-muted focus-visible:ring-1 focus-visible:ring-foreground/15"
        >
          <OptionDot color={value} className="size-2.5" />
        </button>
      }
    />
  );
}

function Iterations({
  schema,
  metaKey,
  disabled,
  run,
  saved,
}: {
  schema: ProjectSchema;
  metaKey: readonly unknown[];
  disabled: boolean;
  run: (key: string, fn: () => Promise<unknown>, fallback: string) => Promise<void>;
  saved: (key: string) => ReactNode;
}) {
  const qc = useQueryClient();
  const fields = schema.custom.filter((f) => f.dataType === "ITERATION");
  if (!fields.length)
    return (
      <FieldSet>
        <FieldLegend>Iterations</FieldLegend>
        <SectionEmpty>This project has no iteration field. Add one in Fields.</SectionEmpty>
      </FieldSet>
    );
  return (
    <FieldGroup>
      {fields.map((f) => {
        const cfg = f.configuration!;
        const all = [...cfg.iterations].sort((a, b) => a.startDate.localeCompare(b.startDate));
        const save = (iterations: { title: string; startDate: string; duration: number }[]) =>
          run(
            f.id,
            () =>
              api
                .updateField(f.id, {
                  iterationConfiguration: {
                    startDate: iterations[0]?.startDate ?? new Date().toISOString().slice(0, 10),
                    duration: cfg.duration,
                    iterations,
                  },
                })
                .then(() => qc.invalidateQueries({ queryKey: metaKey })),
            "Couldn't save the iterations",
          );
        return (
          <FieldSet key={f.id}>
            <FieldLegend className="flex items-center gap-2">
              {f.name} {saved(f.id)}
            </FieldLegend>
            <p className="text-ui text-muted-foreground">
              Every {cfg.duration} days. Completed iterations stay on items for history.
            </p>
            <div className="flex flex-col gap-1">
              {all.map((it) => (
                <div
                  key={it.id}
                  className="group flex h-9 items-center gap-3 rounded-lg px-2 hover:bg-muted"
                >
                  <span className="w-28 truncate text-ui font-medium">{it.title}</span>
                  <span className="text-caption tabular-nums text-muted-foreground">
                    {iterationRangeLabel(it.startDate, it.duration)}
                  </span>
                  {!disabled && (
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      className="ml-auto opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                      aria-label={`Remove ${it.title}`}
                      onClick={() => void save(all.filter((x) => x.id !== it.id))}
                    >
                      <X />
                    </Button>
                  )}
                </div>
              ))}
            </div>
            {!disabled && (
              <Button
                variant="ghost"
                size="sm"
                className="self-start"
                onClick={() => {
                  const last = all.at(-1);
                  const start = last
                    ? new Date(
                        Date.parse(`${last.startDate}T00:00:00Z`) + last.duration * 86_400_000,
                      )
                        .toISOString()
                        .slice(0, 10)
                    : new Date().toISOString().slice(0, 10);
                  void save([
                    ...all,
                    {
                      title: `${f.name} ${all.length + cfg.completedIterations.length + 1}`,
                      startDate: start,
                      duration: cfg.duration,
                    },
                  ]);
                }}
              >
                <Plus data-icon="inline-start" />
                Add iteration
              </Button>
            )}
          </FieldSet>
        );
      })}
    </FieldGroup>
  );
}

function Repositories({
  meta,
  metaKey,
  disabled,
  run,
  confirm,
}: {
  meta: ProjectMeta;
  metaKey: readonly unknown[];
  disabled: boolean;
  run: (key: string, fn: () => Promise<unknown>, fallback: string) => Promise<void>;
  confirm: ReturnType<typeof useConfirm>["confirm"];
}) {
  const qc = useQueryClient();
  const repos = useViewerRepos(!disabled);
  const items: PickerItem[] = useMemo(
    () =>
      (repos.data ?? [])
        .filter((r) => !meta.linkedRepositories.some((l) => l.id === r.id))
        .map((r) => ({ id: r.id, label: r.nameWithOwner })),
    [repos.data, meta.linkedRepositories],
  );
  return (
    <FieldSet>
      <FieldLegend>Repositories</FieldLegend>
      <p className="text-ui text-muted-foreground">
        Linked repositories list this project on their Projects page and come first when creating
        items.
      </p>
      <div className="flex flex-col gap-1">
        {meta.linkedRepositories.map((r) => (
          <div
            key={r.id}
            className="group flex h-9 items-center gap-2 rounded-lg px-2 hover:bg-muted"
          >
            <RepoMark repo={r.nameWithOwner} size="sm" />
            <span className="truncate text-ui">{r.nameWithOwner}</span>
            {!disabled && (
              <Button
                variant="ghost"
                size="xs"
                className="ml-auto opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                onClick={async () => {
                  const ok = await confirm({
                    title: `Unlink ${r.nameWithOwner}?`,
                    body: "Items from it stay in the project.",
                    action: "Unlink",
                  });
                  if (!ok) return;
                  patchMeta(qc, metaKey, (m) => ({
                    ...m,
                    linkedRepositories: m.linkedRepositories.filter((x) => x.id !== r.id),
                  }));
                  void run(
                    "unlink",
                    () => api.linkRepository(meta.id, r.id, false),
                    "Couldn't unlink the repository",
                  );
                }}
              >
                Unlink
              </Button>
            )}
          </div>
        ))}
        {!meta.linkedRepositories.length && <SectionEmpty>No linked repositories.</SectionEmpty>}
      </div>
      {!disabled && (
        <SidebarPicker
          title="Link a repository"
          ariaLabel="Link a repository"
          items={items}
          selectedIds={new Set()}
          loading={repos.isPending}
          closeOnSelect
          align="start"
          onToggle={(id) => {
            const r = repos.data?.find((x) => x.id === id);
            if (!r) return;
            patchMeta(qc, metaKey, (m) => ({
              ...m,
              linkedRepositories: [
                ...m.linkedRepositories,
                { id: r.id, name: r.name, nameWithOwner: r.nameWithOwner },
              ],
            }));
            void run(
              "link",
              () => api.linkRepository(meta.id, r.id, true),
              "Couldn't link the repository",
            );
          }}
          trigger={
            <Button variant="ghost" size="sm" className="self-start">
              <Plus data-icon="inline-start" />
              Link repository
            </Button>
          }
        />
      )}
    </FieldSet>
  );
}

function Workflows({ meta }: { meta: ProjectMeta }) {
  const workflows = useWorkflows(meta.id);
  return (
    <FieldSet>
      <FieldLegend>Workflows</FieldLegend>
      <p className="text-ui text-muted-foreground">
        GitHub runs these automatically. Editing their rules isn't available through the API.
      </p>
      <div className="flex flex-col gap-1">
        {(workflows.data ?? []).map((w) => (
          <div key={w.id} className="flex h-9 items-center gap-2 rounded-lg px-2 hover:bg-muted">
            <span
              aria-hidden
              className={cn(
                "size-1.5 rounded-full",
                w.enabled ? "bg-(--color-success)" : "bg-(--color-fg-faint)",
              )}
            />
            <span className="truncate text-ui">{w.name}</span>
            <span className="text-caption text-muted-foreground">{w.enabled ? "On" : "Off"}</span>
            <Button variant="ghost" size="xs" asChild className="ml-auto">
              <a href={`${meta.url}/workflows/${w.number}`} target="_blank" rel="noreferrer">
                Edit on GitHub
                <ExternalLink data-icon="inline-end" />
              </a>
            </Button>
          </div>
        ))}
        {workflows.isPending && <SectionEmpty>Loading…</SectionEmpty>}
      </div>
    </FieldSet>
  );
}
