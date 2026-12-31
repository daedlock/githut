import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { ChevronRight, CircleDot, ExternalLink, FileText, SquareKanban } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { EmptyState, ErrorState } from "@/app/components/PageState";
import { Button } from "@/app/components/ui/button";
import { CommentSkeleton } from "@/app/components/ui/CommentSkeleton";
import { ComposeBox } from "@/app/components/ui/ComposeBox";
import { Container } from "@/app/components/ui/Container";
import { Field, FieldError, FieldLabel } from "@/app/components/ui/field";
import { Input } from "@/app/components/ui/input";
import { Kbd } from "@/app/components/ui/kbd";
import { IssueFormFields, Required } from "@/app/features/issues/components/IssueFormFields";
import { BackToIssues } from "@/app/features/issues/components/IssueHeader";
import { useAddableProjects } from "@/app/features/issues/components/IssueProjects";
import {
  AssigneesProperty,
  LabelsProperty,
  MilestoneProperty,
  NoValue,
  Property,
  PropertyList,
  TypeProperty,
} from "@/app/features/issues/components/PropertyList";
import { issueGraph } from "@/app/features/issues/graph";
import { useCreateIssue, useRepoIssue } from "@/app/features/issues/hooks";
import { issueKeys } from "@/app/features/issues/keys";
import type { NewIssueSearch } from "@/app/features/issues/newIssueSearch";
import { useAssignableUsers, useIssueTypes, useMilestones } from "@/app/features/issues/repoData";
import type { RepoIssue } from "@/app/features/issues/schemas";
import {
  type FormValues,
  formErrors,
  formToMarkdown,
  type IssueTemplate,
  type IssueTemplates,
  initialValues,
  useIssueTemplates,
} from "@/app/features/issues/templates";
import { addExisting } from "@/app/features/projects/data/api";
import { useRepoLabels } from "@/app/features/pulls/pickers";
import { useMe } from "@/app/hooks/useMe";
import { useRepo } from "@/app/hooks/useRepo";
import { useCanMutate } from "@/app/lib/connectivity";
import { describeError } from "@/app/lib/github/errors";
import {
  clearSentDraft,
  draftKey,
  draftPage,
  sentDraft,
  useDraft,
  useDraftsStore,
} from "@/app/stores/drafts";

const BLANK = "blank";
const IS_MAC = /mac/i.test(navigator.platform);

type Where = { owner: string; repo: string };

/** Pick a template where the repository has some, then write the issue. */
export function NewIssuePage({ owner, repo, search }: Where & { search: NewIssueSearch }) {
  const { data: repository } = useRepo(owner, repo);
  const query = useIssueTemplates(owner, repo);
  const { template: file, parent } = search;

  if (repository?.archived)
    return (
      <Page owner={owner} repo={repo} title="New issue">
        <EmptyState
          icon={CircleDot}
          title="This repository is archived"
          description="It's read-only, so it can't take new issues."
        />
      </Page>
    );
  if (query.isPending)
    return (
      <Page owner={owner} repo={repo} title="New issue" parent={parent}>
        <CommentSkeleton label="Loading issue templates" />
      </Page>
    );
  // Without its templates the repository can still take a plain issue.
  if (query.isError && file !== BLANK)
    return (
      <Page owner={owner} repo={repo} title="New issue" parent={parent}>
        <ErrorState
          title="Couldn't load this repository's issue templates"
          error={query.error}
          onRetry={() => void query.refetch()}
          action={
            <Button asChild variant="secondary" size="sm">
              <Link
                to="/$owner/$repo/issues/new"
                params={{ owner, repo }}
                search={{ ...search, template: BLANK }}
              >
                Write without a template
              </Link>
            </Button>
          }
        />
      </Page>
    );

  const set = query.data;
  const template = set?.templates.find((t) => t.file === file);
  const hasChoice = !!set && set.templates.length + set.contactLinks.length > 0;
  const isPrefilled = search.title != null || search.body != null;
  if (!template && file !== BLANK && hasChoice && !(isPrefilled && !file))
    return <TemplateChooser owner={owner} repo={repo} search={search} set={set} missing={file} />;
  return (
    <IssueForm
      // Each template has its own draft.
      key={`${template?.file ?? BLANK}/${parent ?? ""}`}
      owner={owner}
      repo={repo}
      search={search}
      template={template}
      defaultBody={template ? "" : (set?.defaultBody ?? "")}
      hasChoice={hasChoice}
    />
  );
}

function Page({
  owner,
  repo,
  title,
  parent,
  children,
}: Where & { title: ReactNode; parent?: number; children: ReactNode }) {
  const parentIssue = useRepoIssue(owner, repo, parent);
  return (
    <>
      <Container className="pt-5 pb-4 @3xl/pane:pt-6">
        <BackToIssues owner={owner} repo={repo} />
        <h1 className="text-heading font-[475] tracking-tight text-foreground">
          {parent ? "New sub-issue" : title}
        </h1>
        {parent && (
          <p className="mt-1 text-ui text-muted-foreground">
            Part of{" "}
            <Link
              to="/$owner/$repo/issues/$number"
              params={{ owner, repo, number: parent }}
              className="rounded-sm text-foreground underline-offset-2 outline-none hover:underline focus-visible:ring-1 focus-visible:ring-ring"
            >
              {parentIssue.data?.title} <span className="font-mono">#{parent}</span>
            </Link>
          </p>
        )}
      </Container>
      <Container className="pt-1 pb-8">{children}</Container>
    </>
  );
}

// ─── Templates ───────────────────────────────────────────────────────────

const CHOICE =
  "group flex items-start gap-3 rounded-lg px-4 py-2.5 outline-none transition-colors hover:bg-muted focus-visible:ring-1 focus-visible:ring-ring";

function TemplateChooser({
  owner,
  repo,
  search,
  set,
  missing,
}: Where & { search: NewIssueSearch; set: IssueTemplates; missing: string | undefined }) {
  const { data: repository } = useRepo(owner, repo);
  // Maintainers can always write a blank one, as on GitHub.
  const canBlank = set.blankEnabled || !!repository?.permissions?.push;
  return (
    <Page owner={owner} repo={repo} title="New issue" parent={search.parent}>
      {missing && (
        <p role="status" className="mb-3 text-ui text-muted-foreground">
          This repository has no template called <span className="font-mono">{missing}</span>.
          Choose another one.
        </p>
      )}
      <ul className="-mx-4 flex flex-col gap-1">
        {set.templates.map((t) => (
          <Choice
            key={t.file}
            owner={owner}
            repo={repo}
            search={search}
            file={t.file}
            name={t.name}
            about={t.about}
          />
        ))}
        {canBlank && (
          <Choice
            owner={owner}
            repo={repo}
            search={search}
            file={BLANK}
            name="Blank issue"
            about={
              set.blankEnabled
                ? "Start from nothing."
                : "Start from nothing. Only maintainers see this."
            }
          />
        )}
        {set.contactLinks.map((link) => (
          <li key={link.url}>
            <a href={link.url} target="_blank" rel="noopener noreferrer" className={CHOICE}>
              <ExternalLink
                className="mt-0.5 size-4 shrink-0 text-(--color-fg-faint)"
                aria-hidden
              />
              <ChoiceText name={link.name} about={link.about} />
            </a>
          </li>
        ))}
      </ul>
    </Page>
  );
}

function Choice({
  owner,
  repo,
  search,
  file,
  name,
  about,
}: Where & { search: NewIssueSearch; file: string; name: string; about: string }) {
  const hasDraft = useDraftsStore((s) => draftSlot(owner, repo, file, search) in s.drafts);
  return (
    <li>
      <Link
        to="/$owner/$repo/issues/new"
        params={{ owner, repo }}
        search={{ ...search, template: file }}
        className={CHOICE}
      >
        <FileText className="mt-0.5 size-4 shrink-0 text-(--color-fg-faint)" aria-hidden />
        <ChoiceText name={name} about={about} />
        {hasDraft && <span className="mt-0.5 text-caption text-muted-foreground">Draft</span>}
        <ChevronRight
          className="mt-0.5 size-4 shrink-0 text-(--color-fg-faint) opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
          aria-hidden
        />
      </Link>
    </li>
  );
}

const ChoiceText = ({ name, about }: { name: string; about: string }) => (
  <span className="flex min-w-0 flex-1 flex-col">
    <span className="text-body font-[475] text-foreground">{name}</span>
    {about && <span className="text-ui text-muted-foreground">{about}</span>}
  </span>
);

// ─── Form ────────────────────────────────────────────────────────────────

type Draft = {
  title: string;
  body: string;
  values: FormValues;
  labels: string[];
  assignees: string[];
  /** A number or a title: links may give either. */
  milestone: string | null;
  type: string | null;
  /** Null until changed: then the template's own projects apply. */
  projects: string[] | null;
};

const split = (value: string | undefined) =>
  (value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
const unique = (items: string[]) => [...new Set(items)];

function startingDraft(
  search: NewIssueSearch,
  template: IssueTemplate | undefined,
  defaultBody: string,
): Draft {
  return {
    title: search.title ?? template?.title ?? "",
    body: search.body ?? (template?.kind === "markdown" ? template.body : defaultBody),
    values: template?.kind === "form" ? initialValues(template.fields, search) : {},
    labels: unique([...(template?.labels ?? []), ...split(search.labels)]),
    assignees: unique([...(template?.assignees ?? []), ...split(search.assignees)]),
    milestone: search.milestone ?? null,
    type: search.type ?? template?.type ?? null,
    projects: null,
  };
}

/**
 * One draft per template, and one per prefilled link: following such a link
 * must neither show nor overwrite an unrelated draft.
 */
function draftSlot(owner: string, repo: string, file: string, search: NewIssueSearch): string {
  const { template: _, ...given } = search;
  const link = Object.entries(given)
    .filter(([, value]) => value != null)
    .map(([key, value]) => `${key}=${value}`)
    .sort()
    .join("&");
  return draftKey(draftPage(owner, repo, 0), `new:${file}${link && `?${link}`}`);
}

function useNewIssueDraft(key: string, start: Draft) {
  const [stored, setStored, discard] = useDraft(key);
  const draft = useMemo((): Draft => {
    if (!stored) return start;
    try {
      return { ...start, ...(JSON.parse(stored) as Partial<Draft>) };
    } catch {
      return start;
    }
  }, [stored, start]);
  const change = (patch: Partial<Draft>) => {
    const next = JSON.stringify({ ...draft, ...patch });
    // Back to how it began is no draft.
    if (next === JSON.stringify(start)) discard();
    else setStored(next);
  };
  return { draft, change, stored, setStored, discard };
}

function IssueForm({
  owner,
  repo,
  search,
  template,
  defaultBody,
  hasChoice,
}: Where & {
  search: NewIssueSearch;
  template: IssueTemplate | undefined;
  defaultBody: string;
  hasChoice: boolean;
}) {
  const { parent } = search;
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const { data: repository } = useRepo(owner, repo);
  const { canMutate, reason: offline } = useCanMutate();
  const create = useCreateIssue(owner, repo);
  const parentIssue = useRepoIssue(owner, repo, parent);
  const canSet = !!repository?.permissions?.triage || !!repository?.permissions?.push;

  const [start] = useState(() => startingDraft(search, template, defaultBody));
  const key = draftSlot(owner, repo, template?.file ?? BLANK, search);
  const { draft, change, stored, setStored, discard } = useNewIssueDraft(key, start);

  // ── Names to things ──
  const allLabels = useRepoLabels(owner, repo).data;
  const labels = draft.labels.map((name) => {
    const known = allLabels?.find((l) => l.name.toLowerCase() === name.toLowerCase());
    return {
      name: known?.name ?? name,
      color: known?.color ?? "888888",
      description: known?.description ?? null,
    };
  });
  const people = useAssignableUsers(owner, repo, canSet && draft.assignees.length > 0).data;
  const assignees = draft.assignees.map((login) => ({
    login,
    avatar_url:
      people?.find((p) => p.login === login)?.avatar_url ??
      (login === me?.login ? me.avatar_url : undefined),
  }));
  const milestones = useMilestones(owner, repo, canSet && !!draft.milestone).data;
  const milestone = draft.milestone
    ? milestones?.find((m) => String(m.number) === draft.milestone || m.title === draft.milestone)
    : null;
  const types = useIssueTypes(owner, repo, canSet).data;
  const type = draft.type ? types?.find((t) => t.name === draft.type) : null;
  const [projectsOpened, setProjectsOpened] = useState(false);
  const addable = useAddableProjects(
    owner,
    repo,
    canSet && (projectsOpened || !!template?.projects.length || !!draft.projects?.length),
  );
  const projects = addable.projects.filter((p) =>
    draft.projects
      ? draft.projects.includes(p.id)
      : template?.projects.includes(`${p.owner.login}/${p.number}`.toLowerCase()),
  );

  // ── Validation ──
  const [attempts, setAttempts] = useState(0);
  const form = useRef<HTMLFormElement>(null);
  const fields = template?.kind === "form" ? template.fields : null;
  const errors = attempts && fields ? formErrors(fields, draft.values) : {};
  const titleError = attempts > 0 && !draft.title.trim() ? "Give the issue a title." : undefined;
  useEffect(() => {
    if (attempts) form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
  }, [attempts]);

  const [isFinishing, setFinishing] = useState(false);
  const busy = create.isPending || isFinishing;

  const submit = async () => {
    if (busy || !canMutate) return;
    if (!draft.title.trim() || (fields && Object.keys(formErrors(fields, draft.values)).length)) {
      setAttempts((n) => n + 1);
      return;
    }
    const sent = sentDraft(key, stored);
    let created: RepoIssue;
    try {
      created = await create.mutateAsync({
        title: draft.title.trim(),
        body: fields ? formToMarkdown(fields, draft.values) : draft.body.trim(),
        ...(canSet && {
          labels: draft.labels,
          assignees: draft.assignees,
          milestone: milestone?.number,
          type: draft.type,
        }),
      });
    } catch {
      // The hook said why. The draft is untouched.
      return;
    }
    clearSentDraft(sent);
    setFinishing(true);
    await attach(created);
    setFinishing(false);
    void navigate({
      to: "/$owner/$repo/issues/$number",
      params: { owner, repo, number: created.number },
      replace: true,
    });
  };

  /** What GitHub only takes once the issue exists. It exists whatever happens here. */
  const attach = async (created: RepoIssue) => {
    const failures: string[] = [];
    const id = created.node_id;
    if (!id) return;
    if (parent) {
      try {
        const parentId = parentIssue.data?.node_id;
        if (!parentId) throw new Error(`#${parent} couldn't be loaded.`);
        await issueGraph(
          owner,
          repo,
          `mutation($a: ID!, $b: ID!) {
            addSubIssue(input: { issueId: $a, subIssueId: $b }) { clientMutationId }
          }`,
          { a: parentId, b: id },
        );
        void qc.invalidateQueries({ queryKey: issueKeys.meta(owner, repo, parent) });
        void qc.invalidateQueries({ queryKey: issueKeys.detail(owner, repo, parent) });
        void qc.invalidateQueries({ queryKey: issueKeys.timeline(owner, repo, parent) });
      } catch (error) {
        failures.push(`It isn't a sub-issue of #${parent}. ${describeError(error)}`);
      }
    }
    for (const project of projects) {
      try {
        await addExisting(project.id, id);
      } catch (error) {
        failures.push(`It isn't in ${project.title}. ${describeError(error)}`);
      }
    }
    if (failures.length)
      toast.error(`Issue #${created.number} was created, but not everything was added.`, {
        description: failures.join(" "),
      });
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Enter") return;
    if (e.metaKey || e.ctrlKey) {
      e.preventDefault();
      void submit();
    } else if (e.target instanceof HTMLInputElement) {
      // Enter in a one-line field shouldn't send a half-written issue.
      e.preventDefault();
    }
  };

  const toggle = (list: string[], item: string, on: boolean) =>
    on ? unique([...list, item]) : list.filter((x) => x.toLowerCase() !== item.toLowerCase());
  const templateSets = [...(template?.labels ?? []), ...(template?.assignees ?? [])].length > 0;

  return (
    <Page owner={owner} repo={repo} title={template?.name ?? "New issue"} parent={parent}>
      <form
        ref={form}
        noValidate
        onKeyDown={onKeyDown}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        className="flex flex-col gap-6 @4xl/pane:flex-row @4xl/pane:gap-8"
      >
        <div className="flex min-w-0 flex-1 flex-col gap-5">
          <Field data-invalid={!!titleError || undefined}>
            <FieldLabel htmlFor={`${key}-title`}>
              <span>
                Title <Required />
              </span>
            </FieldLabel>
            <Input
              id={`${key}-title`}
              autoFocus
              value={draft.title}
              maxLength={256}
              aria-required
              aria-invalid={!!titleError || undefined}
              aria-describedby={titleError && `${key}-title-error`}
              onChange={(e) => change({ title: e.target.value })}
            />
            {titleError && <FieldError id={`${key}-title-error`}>{titleError}</FieldError>}
          </Field>

          {fields ? (
            <IssueFormFields
              owner={owner}
              repo={repo}
              fields={fields}
              values={draft.values}
              errors={errors}
              onChange={(id, value) => change({ values: { ...draft.values, [id]: value } })}
            />
          ) : (
            <Field>
              <FieldLabel htmlFor={`${key}-body`}>Description</FieldLabel>
              <ComposeBox
                id={`${key}-body`}
                owner={owner}
                repo={repo}
                value={draft.body}
                onChange={(body) => change({ body })}
                placeholder="What happened, or what do you want to happen?"
                rows={14}
              />
            </Field>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" disabled={busy || !canMutate} title={offline}>
              {busy ? "Creating…" : "Create issue"}
              {!busy && (
                <Kbd aria-hidden className="ml-1 bg-primary-foreground/15 text-primary-foreground">
                  {IS_MAC ? "⌘↵" : "Ctrl ↵"}
                </Kbd>
              )}
            </Button>
            {hasChoice && (
              <Button asChild variant="ghost">
                <Link
                  to="/$owner/$repo/issues/new"
                  params={{ owner, repo }}
                  search={parent ? { parent } : {}}
                >
                  Other templates
                </Link>
              </Button>
            )}
            {stored && !busy && (
              <Button
                type="button"
                variant="ghost"
                className="ml-auto text-muted-foreground"
                onClick={() => {
                  discard();
                  setAttempts(0);
                  toast("Draft discarded", {
                    action: { label: "Undo", onClick: () => setStored(stored) },
                  });
                }}
              >
                Discard draft
              </Button>
            )}
          </div>
        </div>

        <aside aria-label="Issue properties" className="w-full shrink-0 @4xl/pane:w-72">
          {canSet ? (
            <PropertyList className="@4xl/pane:sticky @4xl/pane:top-4">
              <AssigneesProperty
                owner={owner}
                repo={repo}
                canEdit
                assignees={assignees}
                onToggle={(login, on) => change({ assignees: toggle(draft.assignees, login, on) })}
              />
              <LabelsProperty
                owner={owner}
                repo={repo}
                canEdit
                labels={labels}
                onToggle={(name, on) => change({ labels: toggle(draft.labels, name, on) })}
              />
              <TypeProperty
                owner={owner}
                repo={repo}
                canEdit
                type={type}
                onChange={(next) => change({ type: next?.name ?? null })}
              />
              <MilestoneProperty
                owner={owner}
                repo={repo}
                canEdit
                milestone={milestone}
                onChange={(next) => change({ milestone: next ? String(next.number) : null })}
              />
              <Property
                label="Projects"
                picker={{
                  title: "Projects",
                  items: addable.projects.map((p) => ({
                    id: p.id,
                    label: p.title,
                    icon: <SquareKanban className="size-3.5 text-(--color-fg-faint)" />,
                  })),
                  selectedIds: new Set(projects.map((p) => p.id)),
                  onToggle: (id, on) => {
                    const ids = projects.map((p) => p.id);
                    change({ projects: on ? [...ids, id] : ids.filter((x) => x !== id) });
                  },
                  onOpenChange: (open) => open && setProjectsOpened(true),
                  loading: addable.isLoading,
                  placeholder: "Filter projects…",
                  emptyText: addable.error
                    ? `Couldn't load projects. ${describeError(addable.error)}`
                    : "No projects you can add to",
                }}
              >
                {projects.length ? (
                  <span className="flex flex-col gap-1">
                    {projects.map((p) => (
                      <span key={p.id} className="truncate">
                        {p.title}
                      </span>
                    ))}
                  </span>
                ) : (
                  <NoValue />
                )}
              </Property>
            </PropertyList>
          ) : (
            repository && (
              <p className="text-ui text-muted-foreground">
                Maintainers choose the labels, assignees and milestone here.
                {templateSets &&
                  " GitHub adds this template's own ones only when you create the issue on github.com."}
              </p>
            )
          )}
        </aside>
      </form>
    </Page>
  );
}
