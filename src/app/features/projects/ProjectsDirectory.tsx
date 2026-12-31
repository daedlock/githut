/**
 * Projects directory (docs/design/projects.md §2): the List page layout, like
 * Issues. Everything you can see, grouped by owner; or a repo's linked projects.
 */
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { ChevronDown, FileText, Plus, Search, SquareKanban } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { EmptyState, ErrorState } from "@/app/components/PageState";
import { Avatar } from "@/app/components/ui/avatar";
import { Badge } from "@/app/components/ui/badge";
import { Button } from "@/app/components/ui/button";
import { Container } from "@/app/components/ui/Container";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/app/components/ui/dialog";
import { Field, FieldGroup, FieldLabel } from "@/app/components/ui/field";
import { Input } from "@/app/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/app/components/ui/toggle-group";
import { StateTab } from "@/app/features/issues/components/StateTab";
import { type PickerItem, SidebarPicker } from "@/app/features/pulls/components/SidebarPicker";
import { GroupedList } from "@/app/features/repo/components/GroupedList";
import { ListDisplayMenu } from "@/app/features/repo/components/ListDisplayMenu";
import { useListNavigation } from "@/app/hooks/useListNavigation";
import { cn } from "@/app/lib/cn";
import { formatRelativeTime } from "@/app/lib/time";
import { useProjectViewPrefs } from "@/app/stores/projectViewPrefs";
import { DirectoryRowsSkeleton } from "./components/DirectorySkeleton";
import * as api from "./data/api";
import { errorText, explain } from "./data/errors";
import { restore } from "./data/persist";
import {
  ownerProjectsQuery,
  projectKeys,
  repoProjectsQuery,
  seedMetaFromSummary,
  useProjectOwners,
  useViewerRepos,
} from "./data/queries";
import type { Layout, ProjectOwner, ProjectSummary } from "./data/types";

type Sort = "updated" | "title" | "number";

export function ProjectsDirectory({
  repository,
}: {
  repository?: { owner: string; repo: string };
}) {
  const qc = useQueryClient();
  const owners = useProjectOwners();
  const ownerLogins = repository ? [] : (owners.data ?? []).map((o) => o.login);
  const queries: { queryKey: readonly unknown[]; queryFn: () => Promise<ProjectSummary[]> }[] =
    repository
      ? [repoProjectsQuery(repository.owner, repository.repo) as never]
      : ownerLogins.map((login) => ownerProjectsQuery(login) as never);
  const results = useQueries({ queries });
  const keysHash = JSON.stringify(queries.map((q) => q.queryKey));
  useEffect(() => {
    for (const key of JSON.parse(keysHash) as unknown[][]) void restore(qc, key);
  }, [qc, keysHash]);
  const [state, setState] = useState<"open" | "closed">("open");
  const [query, setQuery] = useState("");
  const groupKey = `directory/${repository ? `${repository.owner}/${repository.repo}` : "all"}`;
  const pref = useProjectViewPrefs((s) => s.views[groupKey]);
  const prefs = useProjectViewPrefs();
  const groupBy = (pref?.groupBy ?? (repository ? "none" : "owner")) as "owner" | "none";
  const sort = (pref?.sort ?? "updated") as Sort;
  const collapsed = useMemo(() => new Set(pref?.collapsed ?? []), [pref?.collapsed]);
  const [creating, setCreating] = useState(false);

  const all = useMemo(() => {
    const seen = new Set<string>();
    return results
      .flatMap((r) => r.data ?? [])
      .filter((p) => {
        if (seen.has(p.id)) return false;
        seen.add(p.id);
        return true;
      });
  }, [results]);
  const loading =
    (!repository && owners.isPending) || (results.length > 0 && results.every((r) => r.isPending));
  // A failed refresh keeps showing what we have; only a list we never got is an error.
  const failed = results.filter((r) => r.isError && !r.data);
  const failedLogins = ownerLogins.filter((_, i) => results[i]?.isError && !results[i]?.data);
  const listError =
    (!owners.data && owners.error) ||
    (results.length > 0 && failed.length === results.length ? failed[0]?.error : null);
  const error = !!listError;
  const retry = () => {
    if (owners.isError) void owners.refetch();
    for (const r of failed) void r.refetch();
  };
  const stillLoading = results.some((r) => r.isPending);
  const counts = {
    open: all.filter((p) => !p.closed).length,
    closed: all.filter((p) => p.closed).length,
  };
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = all.filter(
      (p) =>
        p.closed === (state === "closed") &&
        (!q ||
          p.title.toLowerCase().includes(q) ||
          !!p.shortDescription?.toLowerCase().includes(q) ||
          String(p.number) === q.replace("#", "")),
    );
    return [...list].sort((a, b) =>
      sort === "title"
        ? a.title.localeCompare(b.title)
        : sort === "number"
          ? a.number - b.number
          : b.updatedAt.localeCompare(a.updatedAt),
    );
  }, [all, state, query, sort]);
  const groups = useMemo(() => {
    if (groupBy === "none") return [{ key: "all", label: "Projects", items: visible }];
    const map = new Map<string, { owner: ProjectOwner; items: ProjectSummary[] }>();
    for (const p of visible) {
      if (!map.has(p.owner.login)) map.set(p.owner.login, { owner: p.owner, items: [] });
      map.get(p.owner.login)!.items.push(p);
    }
    const order = (owners.data ?? []).map((o) => o.login);
    return [...map.entries()]
      .sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))
      .map(([login, g]) => ({
        key: login,
        label: login,
        avatarUrl: g.owner.avatarUrl,
        items: g.items,
      }));
  }, [visible, groupBy, owners.data]);
  useListNavigation(!loading && !error);

  return (
    <Container className="py-6">
      <h1 className="sr-only">
        {repository ? `Projects linked to ${repository.repo}` : "Projects"}
      </h1>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted p-2">
        <div className="flex items-center">
          <StateTab
            icon={SquareKanban}
            label="Open"
            activeTone="text-[var(--color-success)]"
            count={loading ? undefined : counts.open}
            isActive={state === "open"}
            onClick={() => setState("open")}
          />
          <StateTab
            icon={SquareKanban}
            label="Closed"
            count={loading ? undefined : counts.closed}
            isActive={state === "closed"}
            onClick={() => setState("closed")}
          />
        </div>
        <div className="flex items-center gap-2 @max-[640px]/pane:w-full">
          <div className="relative min-w-0 @max-[640px]/pane:flex-1">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              type="search"
              aria-label="Search projects"
              autoComplete="off"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search…"
              className="h-7 w-44 pl-8 text-ui @max-[640px]/pane:w-full"
            />
          </div>
          <ListDisplayMenu<Sort, "owner" | "none">
            groupBy={groupBy}
            onGroupByChange={(g) => prefs.set(groupKey, "groupBy", g)}
            groupingOptions={[
              { value: "none", label: "No grouping" },
              { value: "owner", label: "Owner" },
            ]}
            groupKeys={groups.map((g) => g.key)}
            collapsedGroups={collapsed}
            onGroupsCollapsed={(keys, on) => prefs.toggle(groupKey, "collapsed", keys, on)}
            ordering={{
              value: sort,
              options: [
                { value: "updated", label: "Last updated" },
                { value: "title", label: "Title" },
                { value: "number", label: "Number" },
              ],
              onChange: (s) => prefs.set(groupKey, "sort", s),
            }}
          />
          {!repository && (
            <Button size="sm" onClick={() => setCreating(true)}>
              <Plus data-icon="inline-start" />
              New project
            </Button>
          )}
        </div>
      </div>
      <div className="mt-4 flex flex-col gap-1">
        {!error && failedLogins.length > 0 && (
          <div role="alert" className="flex items-center gap-2 px-4 pb-2 text-ui text-destructive">
            <span className="min-w-0">
              Couldn't load projects from {failedLogins.join(", ")}. {explain(failed[0]?.error)}
            </span>
            <Button size="xs" variant="secondary" onClick={retry}>
              Try again
            </Button>
          </div>
        )}
        {loading || (stillLoading && !visible.length && !error) ? (
          <DirectoryRowsSkeleton />
        ) : error ? (
          <ErrorState
            title="Couldn't load projects"
            error={new Error(explain(listError))}
            onRetry={retry}
          />
        ) : !visible.length && !(failed.length > 0 && !query) ? (
          <EmptyState
            icon={SquareKanban}
            title={
              query
                ? `No ${state} projects match “${query.trim()}”`
                : state === "closed"
                  ? "No closed projects"
                  : repository
                    ? `No projects are linked to ${repository.repo}`
                    : "No projects yet"
            }
            description={
              query || state === "closed"
                ? undefined
                : repository
                  ? "Link this repository from a project's settings, and it shows up here."
                  : "A project tracks issues, pull requests and drafts across repositories."
            }
            action={
              query ? (
                <Button size="sm" variant="secondary" onClick={() => setQuery("")}>
                  Clear search
                </Button>
              ) : !repository && state === "open" ? (
                <Button size="sm" onClick={() => setCreating(true)}>
                  <Plus data-icon="inline-start" />
                  New project
                </Button>
              ) : undefined
            }
          />
        ) : (
          <GroupedList
            groups={groups}
            groupBy={groupBy === "none" ? "none" : "assignee"}
            kind="issues"
            collapsedGroups={collapsed}
            onGroupsCollapsed={(keys, on) => prefs.toggle(groupKey, "collapsed", keys, on)}
            renderHeaderLead={(g) => (
              <Avatar
                login={g.label}
                avatarUrl={(g as { avatarUrl?: string }).avatarUrl}
                size="xs"
              />
            )}
            renderItems={(items) =>
              items.map((p) => (
                <ProjectRow key={p.id} project={p} onHover={() => seedMetaFromSummary(qc, p)} />
              ))
            }
          />
        )}
      </div>
      {creating && (
        <NewProjectDialog owners={owners.data ?? []} onClose={() => setCreating(false)} />
      )}
    </Container>
  );
}

function ProjectRow({ project: p, onHover }: { project: ProjectSummary; onHover: () => void }) {
  const kind = api.ownerKind(p.owner);
  return (
    <div className="group relative rounded-lg transition-colors duration-120 hover:bg-muted">
      <div className="flex w-full items-start gap-3 px-4 py-2.5">
        <SquareKanban
          aria-hidden
          className={cn(
            "mt-0.5 size-4 shrink-0",
            p.closed ? "text-(--color-fg-faint)" : "text-(--color-success)",
          )}
        />
        <div className="min-w-0 flex-1">
          <Link
            to="/projects/$kind/$login/$number"
            params={{ kind, login: p.owner.login, number: String(p.number) }}
            data-keyboard-list-item
            onMouseEnter={onHover}
            onFocus={onHover}
            className={cn(
              "flex flex-wrap items-baseline gap-x-2 gap-y-1 rounded-sm outline-none",
              "after:absolute after:inset-0 after:z-10 after:rounded-lg after:content-['']",
              "focus-visible:after:ring-1 focus-visible:after:ring-ring",
            )}
          >
            <span className="text-body font-[475] text-foreground">{p.title}</span>
            {p.template && (
              <Badge variant="secondary" className="relative z-20 text-micro">
                Template
              </Badge>
            )}
          </Link>
          <div className="mt-0.5 flex min-w-0 items-center gap-x-1 text-ui whitespace-nowrap text-muted-foreground">
            <span className="font-mono">#{p.number}</span>
            <span>· {p.public ? "Public" : "Private"}</span>
            <span>· updated {formatRelativeTime(p.updatedAt)}</span>
            {p.repositories.totalCount > 0 && (
              <span>
                · {p.repositories.totalCount} repo{p.repositories.totalCount === 1 ? "" : "s"}
              </span>
            )}
            {p.shortDescription && (
              <span className="hidden min-w-0 truncate @3xl/pane:block">
                · {p.shortDescription}
              </span>
            )}
          </div>
        </div>
        <span className="hidden shrink-0 pt-0.5 text-caption tabular-nums text-muted-foreground @md/pane:inline">
          {p.items.totalCount.toLocaleString()} item{p.items.totalCount === 1 ? "" : "s"}
        </span>
      </div>
    </div>
  );
}

function NewProjectDialog({ owners, onClose }: { owners: ProjectOwner[]; onClose: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [title, setTitle] = useState("");
  // Owners may still be loading when the dialog opens.
  const [picked, setPicked] = useState<ProjectOwner | undefined>();
  const owner = picked ?? owners[0];
  const [start, setStart] = useState<Layout | "template">("TABLE_LAYOUT");
  const [template, setTemplate] = useState<{ id: string; title: string } | null>(null);
  const [repo, setRepo] = useState<{ id: string; nameWithOwner: string } | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const repos = useViewerRepos();
  const ownerItems: PickerItem[] = owners.map((o) => ({
    id: o.login,
    label: o.login,
    icon: <Avatar login={o.login} avatarUrl={o.avatarUrl} size="sm" />,
  }));
  const templates =
    owner?.__typename === "Organization"
      ? (qc
          .getQueryData<ProjectSummary[]>(projectKeys.ownerProjects(owner.login))
          ?.filter((p) => p.template) ?? [])
      : [];
  const submit = async () => {
    if (!title.trim() || !owner || pending) return;
    setPending(true);
    setError(null);
    try {
      let created: { number: number; owner: ProjectOwner };
      if (start === "template" && template)
        created = await api.copyProject(owner.id, template.id, title.trim());
      else {
        const p = await api.createProject(owner.id, title.trim(), repo?.id);
        created = p;
        const firstView = (p as { views?: { nodes: { id: string }[] } }).views?.nodes[0];
        if (firstView && start !== "TABLE_LAYOUT" && start !== "template")
          // The project exists by now: failing here must not invite a second create.
          await api
            .updateView(firstView.id, {
              layout: start,
              name: start === "BOARD_LAYOUT" ? "Board" : "Roadmap",
            })
            .catch((e) =>
              toast.error(errorText(e, "The project was created, but its view stayed a list")),
            );
      }
      void qc.invalidateQueries({ queryKey: projectKeys.ownerProjects(owner.login) });
      onClose();
      void navigate({
        to: "/projects/$kind/$login/$number",
        params: { kind: api.ownerKind(owner), login: owner.login, number: String(created.number) },
      });
    } catch (e) {
      setError(errorText(e, "Couldn't create the project"));
    } finally {
      setPending(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>New project</DialogTitle>
          <DialogDescription>
            Projects plan work across repositories with List, Board and Roadmap views.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="project-title">Title</FieldLabel>
              <Input
                id="project-title"
                autoFocus
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Q1 roadmap"
                className="text-ui"
              />
            </Field>
            <Field>
              <FieldLabel>Owner</FieldLabel>
              <SidebarPicker
                title="Owner"
                ariaLabel="Owner"
                items={ownerItems}
                selectedIds={new Set(owner ? [owner.login] : [])}
                closeOnSelect
                align="start"
                onToggle={(login) => {
                  setPicked(owners.find((o) => o.login === login));
                  // Templates belong to one organization.
                  setTemplate(null);
                  if (start === "template") setStart("TABLE_LAYOUT");
                }}
                trigger={
                  <Button type="button" variant="outline" className="justify-between text-ui">
                    <span className="flex items-center gap-2">
                      {owner && (
                        <Avatar login={owner.login} avatarUrl={owner.avatarUrl} size="sm" />
                      )}
                      {owner?.login ?? "Choose an owner"}
                    </span>
                    <ChevronDown data-icon="inline-end" />
                  </Button>
                }
              />
            </Field>
            <Field>
              <FieldLabel>Start from</FieldLabel>
              <ToggleGroup
                type="single"
                variant="outline"
                size="sm"
                value={start}
                onValueChange={(v) => v && setStart(v as typeof start)}
                className="justify-start"
              >
                <ToggleGroupItem value="TABLE_LAYOUT">List</ToggleGroupItem>
                <ToggleGroupItem value="BOARD_LAYOUT">Board</ToggleGroupItem>
                <ToggleGroupItem value="ROADMAP_LAYOUT">Roadmap</ToggleGroupItem>
                {templates.length > 0 && (
                  <ToggleGroupItem value="template">Template</ToggleGroupItem>
                )}
              </ToggleGroup>
              {start === "template" && (
                <SidebarPicker
                  title="Template"
                  ariaLabel="Template"
                  items={templates.map((t) => ({
                    id: t.id,
                    label: t.title,
                    icon: <FileText className="size-3.5" />,
                  }))}
                  selectedIds={new Set(template ? [template.id] : [])}
                  closeOnSelect
                  align="start"
                  onToggle={(id) => setTemplate(templates.find((t) => t.id === id) ?? null)}
                  trigger={
                    <Button type="button" variant="outline" size="sm" className="justify-between">
                      {template?.title ?? "Choose a template"}
                      <ChevronDown data-icon="inline-end" />
                    </Button>
                  }
                />
              )}
            </Field>
            {start !== "template" && (
              <Field>
                <FieldLabel>Repository</FieldLabel>
                <SidebarPicker
                  title="Link a repository"
                  ariaLabel="Link a repository"
                  items={(repos.data ?? []).map((r) => ({ id: r.id, label: r.nameWithOwner }))}
                  loading={repos.isPending}
                  selectedIds={new Set(repo ? [repo.id] : [])}
                  closeOnSelect
                  align="start"
                  onToggle={(id, next) =>
                    setRepo(next ? (repos.data?.find((r) => r.id === id) ?? null) : null)
                  }
                  trigger={
                    <Button
                      type="button"
                      variant="outline"
                      className={cn("justify-between text-ui", !repo && "text-muted-foreground")}
                    >
                      {repo?.nameWithOwner ?? "Link a repository (optional)"}
                      <ChevronDown data-icon="inline-end" />
                    </Button>
                  }
                />
              </Field>
            )}
            {error && (
              <p role="alert" className="text-ui text-destructive">
                {error}
              </p>
            )}
          </FieldGroup>
          <DialogFooter className="mt-6">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!title.trim() || !owner || pending || (start === "template" && !template)}
            >
              {pending && (
                <span
                  className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent"
                  aria-hidden
                />
              )}
              Create project
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
