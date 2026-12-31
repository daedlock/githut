import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { SquareKanban } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { NoValue, Property } from "@/app/features/issues/components/PropertyList";
import { ProjectStatusIcon } from "@/app/features/projects/components/glyphs";
import {
  addExisting,
  fetchItem,
  graph,
  ownerKind,
  setItemField,
} from "@/app/features/projects/data/api";
import { STATUS_FIELD } from "@/app/features/projects/data/graphql";
import { removeWrite } from "@/app/features/projects/data/mutations";
import {
  metaQuery,
  ownerProjectsQuery,
  projectKeys,
  repoProjectsQuery,
} from "@/app/features/projects/data/queries";
import type { Field, ProjectOwner } from "@/app/features/projects/data/types";
import { SidebarPicker } from "@/app/features/pulls/components/SidebarPicker";
import { describeError } from "@/app/lib/github/errors";

type Membership = {
  itemId: string;
  project: {
    id: string;
    title: string;
    number: number;
    owner: ProjectOwner;
    viewerCanUpdate: boolean;
  };
  optionId: string | null;
  field: Field | null;
};
type Memberships = { contentId: string | null; memberships: Membership[] };

type RawItem = {
  id: string;
  isArchived: boolean;
  project: Membership["project"] & { statusField: Field | null };
  status: { optionId?: string } | null;
};

const QUERY = `query IssueProjectItems($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) { issue(number: $number) { id
    projectItems(first: 20) { nodes { id isArchived
      project { id title number viewerCanUpdate
        owner { __typename ... on Organization { id login } ... on User { id login } }
        ${STATUS_FIELD} }
      status: fieldValueByName(name: "Status") { ... on ProjectV2ItemFieldSingleSelectValue { optionId } }
    } }
  } }
}`;

// Under the Projects feature's prefix, so its writes refresh this too.
const membershipsKey = (owner: string, repo: string, number: number) =>
  ["projects", "memberships", owner, repo, number, "issue"] as const;

/** Open projects of the owner and the repository that the viewer can add to. */
export function useAddableProjects(owner: string, repo: string, enabled: boolean) {
  const owned = useQuery({ ...ownerProjectsQuery(owner), enabled });
  const linked = useQuery({ ...repoProjectsQuery(owner, repo), enabled });
  const projects = useMemo(() => {
    const byId = new Map(
      [...(linked.data ?? []), ...(owned.data ?? [])].map((p) => [p.id, p] as const),
    );
    return [...byId.values()].filter((p) => !p.closed && !p.template && p.viewerCanUpdate);
  }, [owned.data, linked.data]);
  return {
    projects,
    isLoading: owned.isLoading || linked.isLoading,
    error: owned.error && linked.error,
  };
}

/** The projects an issue is in, each with its status. */
export function IssueProjects({
  owner,
  repo,
  number,
}: {
  owner: string;
  repo: string;
  number: number;
}) {
  const qc = useQueryClient();
  const key = membershipsKey(owner, repo, number);
  const query = useQuery({
    queryKey: key,
    queryFn: async (): Promise<Memberships> => {
      const data = await graph<{
        repository: {
          issue: { id: string; projectItems: { nodes: (RawItem | null)[] } } | null;
        } | null;
      }>(QUERY, { owner, repo, number });
      const issue = data.repository?.issue;
      return {
        contentId: issue?.id ?? null,
        memberships: (issue?.projectItems.nodes ?? []).flatMap((item) =>
          item && !item.isArchived
            ? [
                {
                  itemId: item.id,
                  project: item.project,
                  optionId: item.status?.optionId ?? null,
                  field: item.project.statusField?.id ? item.project.statusField : null,
                },
              ]
            : [],
        ),
      };
    },
  });
  const [opened, setOpened] = useState(false);
  const addable = useAddableProjects(owner, repo, opened);
  const memberships = query.data?.memberships ?? [];
  const contentId = query.data?.contentId;

  /** Removing deletes the item's field values, so read them first: Undo writes them back. */
  const remove = async ({ itemId, project }: Membership) => {
    const [item, meta] = await Promise.all([
      fetchItem(itemId),
      qc.fetchQuery({
        ...metaQuery(ownerKind(project.owner), project.owner.login, project.number),
        staleTime: 0,
      }),
    ]);
    const undo = await removeWrite(qc, project.id, [itemId], {
      items: item ? [item] : [],
      fields: meta.fields,
    });
    toast.success(`Removed from ${project.title}`, {
      action: undo && {
        label: "Undo",
        onClick: () =>
          void undo()
            .catch((error) =>
              toast.error(`Couldn't fully undo the removal from ${project.title}.`, {
                description: describeError(error),
              }),
            )
            .finally(() => qc.invalidateQueries({ queryKey: key })),
      },
    });
  };

  const toggle = useMutation({
    mutationFn: async ({ projectId, added }: { projectId: string; added: boolean }) => {
      if (added) return void (await addExisting(projectId, contentId!));
      const membership = memberships.find((m) => m.project.id === projectId);
      if (membership) await remove(membership);
    },
    onSuccess: async (_data, { projectId }) => {
      void qc.invalidateQueries({ queryKey: projectKeys.items(projectId) });
      await qc.invalidateQueries({ queryKey: key });
    },
    onError: (error, { added }) =>
      toast.error(`Couldn't ${added ? "add this to" : "remove this from"} the project.`, {
        description: describeError(error),
      }),
  });

  const setStatus = useMutation({
    mutationFn: ({ m, optionId }: { m: Membership; optionId: string | null }) =>
      setItemField(
        m.project.id,
        m.itemId,
        m.field!,
        optionId ? { kind: "option", optionId } : null,
      ),
    onMutate: ({ m, optionId }) => {
      void qc.cancelQueries({ queryKey: key });
      const write = (value: string | null) =>
        qc.setQueryData<Memberships>(
          key,
          (d) =>
            d && {
              ...d,
              memberships: d.memberships.map((x) =>
                x.itemId === m.itemId ? { ...x, optionId: value } : x,
              ),
            },
        );
      write(optionId);
      return () => write(m.optionId);
    },
    onError: (error, { m }, undo) => {
      undo?.();
      toast.error(`Couldn't change the status in ${m.project.title}.`, {
        description: describeError(error),
      });
    },
    onSettled: (_d, _e, { m }) =>
      void qc.invalidateQueries({ queryKey: projectKeys.items(m.project.id) }),
  });

  const items = useMemo(() => {
    const all = new Map(addable.projects.map((p) => [p.id, p.title] as const));
    for (const m of query.data?.memberships ?? [])
      if (m.project.viewerCanUpdate) all.set(m.project.id, m.project.title);
    return [...all].map(([id, label]) => ({
      id,
      label,
      icon: <SquareKanban className="size-3.5 text-(--color-fg-faint)" />,
    }));
  }, [addable.projects, query.data]);

  return (
    <Property
      label="Projects"
      picker={
        contentId
          ? {
              title: "Projects",
              items,
              selectedIds: new Set(memberships.map((m) => m.project.id)),
              onToggle: (projectId, added) => toggle.mutate({ projectId, added }),
              onOpenChange: (open) => open && setOpened(true),
              closeOnSelect: true,
              loading: addable.isLoading,
              placeholder: "Filter projects…",
              emptyText: addable.error
                ? `Couldn't load projects. ${describeError(addable.error)}`
                : "No projects you can add to",
            }
          : undefined
      }
    >
      {query.isPending ? (
        <NoValue>Loading…</NoValue>
      ) : query.isError ? (
        <span role="alert" className="text-muted-foreground">
          Couldn't load projects. {describeError(query.error)}
        </span>
      ) : !memberships.length ? (
        <NoValue>{toggle.isPending ? "Adding…" : "None"}</NoValue>
      ) : (
        <span className="flex flex-col gap-1.5">
          {memberships.map((m) => (
            <span key={m.itemId} className="flex min-w-0 flex-col items-start">
              <Link
                to="/projects/$kind/$login/$number"
                params={{
                  kind: ownerKind(m.project.owner),
                  login: m.project.owner.login,
                  number: String(m.project.number),
                }}
                search={{ item: m.itemId } as never}
                className="pointer-events-auto max-w-full truncate rounded-sm underline-offset-2 outline-none hover:underline focus-visible:ring-1 focus-visible:ring-ring"
              >
                {m.project.title}
              </Link>
              {m.field?.options && (
                <SidebarPicker
                  title="Status"
                  ariaLabel={`Status in ${m.project.title}`}
                  items={m.field.options.map((option) => ({
                    id: option.id,
                    label: option.name,
                    icon: <ProjectStatusIcon field={m.field!} optionId={option.id} />,
                  }))}
                  selectedIds={new Set(m.optionId ? [m.optionId] : [])}
                  closeOnSelect
                  quickKeys
                  disabled={!m.project.viewerCanUpdate}
                  onToggle={(optionId, next) =>
                    setStatus.mutate({ m, optionId: next ? optionId : null })
                  }
                  trigger={
                    <button
                      type="button"
                      disabled={!m.project.viewerCanUpdate}
                      aria-label={`Status in ${m.project.title}`}
                      className="pointer-events-auto -ml-1 flex h-6 max-w-full items-center gap-1 rounded-md px-1 text-caption text-muted-foreground outline-none transition-colors enabled:hover:bg-accent enabled:hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
                    >
                      <ProjectStatusIcon field={m.field} optionId={m.optionId ?? undefined} />
                      <span className="truncate">
                        {m.field.options.find((o) => o.id === m.optionId)?.name ?? "No status"}
                      </span>
                    </button>
                  }
                />
              )}
            </span>
          ))}
        </span>
      )}
    </Property>
  );
}
