/**
 * Project settings (docs/design/projects.md §8), built like the app Settings
 * dialog: a section list and a scrolling pane. Each field saves on its own,
 * with a quiet check when GitHub confirms and a toast when it refuses.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Check, ExternalLink, Plus } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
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
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  Field as FormField,
} from "@/app/components/ui/field";
import { Input } from "@/app/components/ui/input";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import { Switch } from "@/app/components/ui/switch";
import { Textarea } from "@/app/components/ui/textarea";
import { type PickerItem, SidebarPicker } from "@/app/features/pulls/components/SidebarPicker";
import { cn } from "@/app/lib/cn";
import * as api from "../data/api";
import { errorText, explain } from "../data/errors";
import { patchMeta, revertMeta } from "../data/mutations";
import { useViewerRepos, useWorkflows } from "../data/queries";
import type { ProjectMeta } from "../data/types";
import type { ProjectSchema } from "../model/schema";
import { FieldSettings } from "./FieldSettings";
import { type ConfirmRequest, useConfirm } from "./ProjectStates";

const SECTIONS = ["General", "Fields", "Repositories", "On GitHub", "Close or delete"] as const;
type Section = (typeof SECTIONS)[number];

/** Saves one setting. Resolves to false when it failed and was reported. */
export type SettingsWrite = (
  key: string,
  /** "Couldn't rename the field" */
  what: string,
  job: {
    /** Shown before GitHub answers, and put back if it refuses. */
    apply?: (m: ProjectMeta) => ProjectMeta;
    send: () => Promise<unknown>;
  },
) => Promise<boolean>;

function useSaved() {
  const [saved, setSaved] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  const mark = useCallback((key: string) => {
    setSaved(key);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setSaved(null), 1440);
  }, []);
  const check = (key: string) => (
    <span role="status" className="inline-flex">
      {saved === key && (
        <>
          <Check
            aria-hidden
            className="size-3.5 animate-in text-(--color-success) duration-120 fade-in-0"
          />
          <span className="sr-only">Saved</span>
        </>
      )}
    </span>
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
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  meta: ProjectMeta;
  metaKey: readonly unknown[];
  schema: ProjectSchema;
  canEdit: boolean;
}) {
  const [section, setSection] = useState<Section>("General");
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { confirm, dialog } = useConfirm();
  const { mark, check } = useSaved();
  const write = useCallback<SettingsWrite>(
    async (key, what, { apply, send }) => {
      const before = apply && patchMeta(qc, metaKey, apply);
      const after = qc.getQueryData<ProjectMeta>(metaKey);
      try {
        await send();
        mark(key);
        return true;
      } catch (e) {
        if (before && after) revertMeta(qc, metaKey, before, after);
        toast.error(errorText(e, what));
        return false;
      }
    },
    [qc, metaKey, mark],
  );
  const refreshLists = () => {
    void qc.invalidateQueries({ queryKey: ["projects", "owner"] });
    void qc.invalidateQueries({ queryKey: ["projects", "repo"] });
  };
  const update = async (
    key: string,
    patch: Parameters<typeof api.updateProject>[1],
    optimistic = false,
  ) => {
    const apply = (m: ProjectMeta) => ({ ...m, ...patch });
    const ok = await write(key, "Couldn't save", {
      apply: optimistic ? apply : undefined,
      send: () => api.updateProject(meta.id, patch),
    });
    if (ok) {
      patchMeta(qc, metaKey, apply);
      refreshLists();
    }
    return ok;
  };
  const disabled = !canEdit;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[min(640px,85dvh)] w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
        <DialogHeader className="px-5 pt-4 pb-3">
          <DialogTitle>Project settings</DialogTitle>
          <DialogDescription>
            {disabled
              ? "You can view these settings. Changing them needs write access to the project."
              : "Changes save to GitHub as you make them."}
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 max-sm:flex-col">
          <nav
            aria-label="Settings sections"
            className="flex shrink-0 gap-0.5 px-3 pb-3 max-sm:overflow-x-auto sm:w-44 sm:flex-col"
          >
            {SECTIONS.map((s) => (
              <button
                key={s}
                type="button"
                aria-current={section === s ? "page" : undefined}
                onClick={() => setSection(s)}
                className={cn(
                  "flex h-7 shrink-0 items-center rounded-md px-2 text-left text-ui whitespace-nowrap outline-none transition-colors duration-120 focus-visible:ring-1 focus-visible:ring-ring",
                  section === s
                    ? "bg-accent text-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {s}
              </button>
            ))}
          </nav>
          <div key={section} className="min-h-0 flex-1 overflow-y-auto px-5 pb-6">
            {section === "General" && (
              <General
                meta={meta}
                disabled={disabled}
                update={update}
                saved={check}
                confirm={confirm}
                setTemplate={(template) =>
                  void write("template", "Couldn't change the template setting", {
                    apply: (m) => ({ ...m, template }),
                    send: () => api.setTemplate(meta.id, template),
                  })
                }
              />
            )}
            {section === "Fields" && (
              <FieldSettings
                meta={meta}
                metaKey={metaKey}
                schema={schema}
                disabled={disabled}
                write={write}
                saved={check}
                confirm={confirm}
              />
            )}
            {section === "Repositories" && (
              <Repositories
                meta={meta}
                disabled={disabled}
                write={write}
                confirm={confirm}
                unlink={async (id) => {
                  await api.linkRepository(meta.id, id, false);
                  patchMeta(qc, metaKey, (m) => ({
                    ...m,
                    linkedRepositories: m.linkedRepositories.filter((x) => x.id !== id),
                  }));
                  refreshLists();
                }}
              />
            )}
            {section === "On GitHub" && <OnGitHub meta={meta} />}
            {section === "Close or delete" && (
              <FieldSet className="min-w-0">
                <FieldLegend>Close or delete</FieldLegend>
                <ActionRow
                  title={meta.closed ? "Reopen project" : "Close project"}
                  description={
                    meta.closed
                      ? "Lists it with your open projects again."
                      : "Moves it out of your open projects. You can reopen it at any time."
                  }
                >
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={disabled}
                    onClick={() => void update("closed", { closed: !meta.closed }, true)}
                  >
                    {meta.closed ? "Reopen" : "Close"}
                  </Button>
                </ActionRow>
                <ActionRow
                  title="Delete project"
                  description="Deletes its views, fields and drafts for good. Issues and pull requests stay in their repositories."
                >
                  <Button
                    variant="destructive"
                    size="sm"
                    disabled={disabled}
                    onClick={() =>
                      confirm({
                        title: `Delete “${meta.title}”?`,
                        body: "Its views, field values and drafts are deleted for good. Issues and pull requests stay in their repositories.",
                        action: "Delete project",
                        destructive: true,
                        run: async () => {
                          await api.deleteProject(meta.id);
                          refreshLists();
                          onOpenChange(false);
                          void navigate({ to: "/projects" });
                          toast.success(`Deleted “${meta.title}”`);
                        },
                      })
                    }
                  >
                    Delete
                  </Button>
                </ActionRow>
              </FieldSet>
            )}
          </div>
        </div>
        {dialog}
      </DialogContent>
    </Dialog>
  );
}

function ActionRow({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center gap-6">
      <div className="min-w-0 flex-1">
        <p className="text-ui font-medium">{title}</p>
        <p className="text-ui text-muted-foreground">{description}</p>
      </div>
      {children}
    </div>
  );
}

/** Saves on leaving it or on ↵, and on closing the dialog. A refused edit stays typed. */
function SavedInput({
  id,
  label,
  description,
  value,
  multiline,
  required,
  disabled,
  onSave,
  saved,
}: {
  id: string;
  label: string;
  description?: string;
  value: string;
  multiline?: boolean;
  required?: boolean;
  disabled: boolean;
  onSave: (v: string) => void;
  saved: ReactNode;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    const next = multiline ? draft : draft.trim();
    if (disabled || next === value) return;
    if (required && !next) setDraft(value);
    else onSave(next);
  };
  const latest = useRef(commit);
  latest.current = commit;
  const focused = useRef(false);
  useEffect(() => () => void (focused.current && latest.current()), []);
  const shared = {
    id,
    value: draft,
    disabled,
    onFocus: () => {
      focused.current = true;
    },
    onBlur: () => {
      focused.current = false;
      commit();
    },
    className: "text-ui",
  };
  return (
    <FormField>
      <FieldLabel htmlFor={id} className="flex items-center gap-2">
        {label}
        {saved}
      </FieldLabel>
      {multiline ? (
        <Textarea rows={8} {...shared} onChange={(e) => setDraft(e.target.value)} />
      ) : (
        <Input
          {...shared}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && commit()}
        />
      )}
      {description && <FieldDescription>{description}</FieldDescription>}
    </FormField>
  );
}

function General({
  meta,
  disabled,
  update,
  saved,
  confirm,
  setTemplate,
}: {
  meta: ProjectMeta;
  disabled: boolean;
  update: (key: string, patch: Parameters<typeof api.updateProject>[1]) => Promise<boolean>;
  saved: (key: string) => ReactNode;
  confirm: (r: ConfirmRequest) => void;
  setTemplate: (t: boolean) => void;
}) {
  return (
    <FieldGroup>
      <SavedInput
        id="project-title"
        label="Title"
        required
        value={meta.title}
        disabled={disabled}
        onSave={(title) => void update("title", { title })}
        saved={saved("title")}
      />
      <SavedInput
        id="project-description"
        label="Short description"
        value={meta.shortDescription ?? ""}
        disabled={disabled}
        onSave={(shortDescription) => void update("desc", { shortDescription })}
        saved={saved("desc")}
      />
      <SavedInput
        id="project-readme"
        label="README"
        value={meta.readme ?? ""}
        multiline
        disabled={disabled}
        onSave={(readme) => void update("readme", { readme })}
        saved={saved("readme")}
        description="Markdown, shown on the project's Overview."
      />
      <FormField orientation="horizontal">
        <FieldContent>
          <FieldLabel htmlFor="project-public" className="flex items-center gap-2">
            Public {saved("public")}
          </FieldLabel>
          <FieldDescription>
            Anyone can see a public project. Items from private repositories stay hidden.
          </FieldDescription>
        </FieldContent>
        <Switch
          id="project-public"
          checked={meta.public}
          disabled={disabled}
          onCheckedChange={(on) =>
            confirm({
              title: on ? "Make the project public?" : "Make the project private?",
              body: on
                ? "Anyone on the internet will be able to see it."
                : "Only people with access will see it.",
              action: on ? "Make public" : "Make private",
              run: () => update("public", { public: on }),
            })
          }
        />
      </FormField>
      {meta.owner.__typename === "Organization" && (
        <FormField orientation="horizontal">
          <FieldContent>
            <FieldLabel htmlFor="project-template" className="flex items-center gap-2">
              Template {saved("template")}
            </FieldLabel>
            <FieldDescription>
              People in {meta.owner.login} can start new projects from it.
            </FieldDescription>
          </FieldContent>
          <Switch
            id="project-template"
            checked={meta.template}
            disabled={disabled}
            onCheckedChange={setTemplate}
          />
        </FormField>
      )}
    </FieldGroup>
  );
}

function Repositories({
  meta,
  disabled,
  write,
  confirm,
  unlink,
}: {
  meta: ProjectMeta;
  disabled: boolean;
  write: SettingsWrite;
  confirm: (r: ConfirmRequest) => void;
  unlink: (id: string) => Promise<void>;
}) {
  const repos = useViewerRepos(!disabled);
  const items: PickerItem[] = useMemo(
    () =>
      (repos.data ?? [])
        .filter((r) => !meta.linkedRepositories.some((l) => l.id === r.id))
        .map((r) => ({ id: r.id, label: r.nameWithOwner })),
    [repos.data, meta.linkedRepositories],
  );
  return (
    <FieldSet className="min-w-0">
      <FieldLegend>Repositories</FieldLegend>
      <p className="text-ui text-muted-foreground">
        A linked repository lists this project on its Projects page and comes first when you create
        an item.
      </p>
      <div className="-mx-2 flex flex-col">
        {meta.linkedRepositories.map((r) => (
          <div
            key={r.id}
            className="group flex h-9 items-center gap-2 rounded-md px-2 hover:bg-muted"
          >
            <RepoMark repo={r.nameWithOwner} size="sm" />
            <span className="min-w-0 truncate font-mono text-code">{r.nameWithOwner}</span>
            {!disabled && (
              <Button
                variant="ghost"
                size="xs"
                aria-label={`Unlink ${r.nameWithOwner}`}
                className="ml-auto opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
                onClick={() =>
                  confirm({
                    title: `Unlink ${r.nameWithOwner}?`,
                    body: "Its items stay in the project.",
                    action: "Unlink",
                    run: () => unlink(r.id),
                  })
                }
              >
                Unlink
              </Button>
            )}
          </div>
        ))}
      </div>
      {!disabled && (
        <SidebarPicker
          title="Link a repository"
          ariaLabel="Link a repository"
          placeholder="Find a repository"
          items={items}
          selectedIds={NONE}
          loading={repos.isPending}
          emptyText={
            repos.isError
              ? `Couldn't load your repositories. ${explain(repos.error)}`
              : "No matching repositories"
          }
          closeOnSelect
          align="start"
          onToggle={(id) => {
            const r = repos.data?.find((x) => x.id === id);
            if (!r) return;
            void write("link", "Couldn't link the repository", {
              apply: (m) => ({
                ...m,
                linkedRepositories: [
                  ...m.linkedRepositories,
                  { id: r.id, name: r.name, nameWithOwner: r.nameWithOwner },
                ],
              }),
              send: () => api.linkRepository(meta.id, r.id, true),
            });
          }}
          trigger={
            <Button variant="ghost" size="sm" className="-ml-2 self-start text-muted-foreground">
              <Plus data-icon="inline-start" />
              Link repository
            </Button>
          }
        />
      )}
    </FieldSet>
  );
}
const NONE: ReadonlySet<string> = new Set();

/** Everything GitHub's API doesn't let an app do, in one place. */
function OnGitHub({ meta }: { meta: ProjectMeta }) {
  const workflows = useWorkflows(meta.id);
  return (
    <FieldGroup>
      <FieldSet className="min-w-0">
        <FieldLegend>On GitHub</FieldLegend>
        <p className="text-ui text-muted-foreground">
          Githut can't show these, so they open on GitHub.
        </p>
        <div className="-mx-2 flex flex-col">
          <OutLink href={`${meta.url}/settings/access`} label="People and access" />
          <OutLink href={`${meta.url}/insights`} label="Insights and charts" />
          <OutLink href={`${meta.url}/workflows`} label="Workflow rules and auto-add" />
        </div>
      </FieldSet>
      <FieldSet className="min-w-0">
        <FieldLegend variant="label">Workflows</FieldLegend>
        {workflows.isPending ? (
          <SkeletonGroup className="flex flex-col gap-4 py-2" label="Loading the workflows">
            {[40, 56, 48].map((w) => (
              <Skeleton key={w} className="h-3" style={{ width: `${w}%` }} />
            ))}
          </SkeletonGroup>
        ) : workflows.isError ? (
          <div role="alert" className="flex items-center gap-3 text-ui text-muted-foreground">
            <span className="min-w-0 flex-1">
              Couldn't load the workflows. {explain(workflows.error)}
            </span>
            <Button variant="secondary" size="sm" onClick={() => void workflows.refetch()}>
              Try again
            </Button>
          </div>
        ) : !workflows.data.length ? (
          <p className="text-ui text-muted-foreground">This project has no workflows.</p>
        ) : (
          <div className="-mx-2 flex flex-col">
            {workflows.data.map((w) => (
              <OutLink
                key={w.id}
                href={`${meta.url}/workflows/${w.number}`}
                label={w.name}
                detail={w.enabled ? "On" : "Off"}
              />
            ))}
          </div>
        )}
      </FieldSet>
    </FieldGroup>
  );
}

function OutLink({ href, label, detail }: { href: string; label: string; detail?: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="group flex h-8 items-center gap-2 rounded-md px-2 text-ui outline-none hover:bg-muted focus-visible:ring-1 focus-visible:ring-ring"
    >
      <span className="min-w-0 truncate">{label}</span>
      {detail && <span className="ml-auto text-caption text-muted-foreground">{detail}</span>}
      <ExternalLink
        aria-hidden
        className={cn(
          "size-3.5 shrink-0 text-(--color-fg-faint) group-hover:text-foreground",
          !detail && "ml-auto",
        )}
      />
    </a>
  );
}
