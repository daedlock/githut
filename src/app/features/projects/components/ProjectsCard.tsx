/**
 * The issue / PR sidebar's Projects card (docs/design/projects.md §6.5): each
 * membership with its Status (editable), and Add to project.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { SquareKanban } from "lucide-react";
import { useMemo } from "react";
import { toast } from "sonner";
import { Button } from "@/app/components/ui/button";
import { Card } from "@/app/components/ui/card";
import { SectionEmpty, SectionHeader } from "@/app/components/ui/SectionHeader";
import { type PickerItem, SidebarPicker } from "@/app/features/pulls/components/SidebarPicker";
import { graph, ownerKind, setItemField } from "../data/api";
import { errorText } from "../data/errors";
import { STATUS_FIELD } from "../data/graphql";
import { ownerProjectsQuery, projectKeys, useProjectOwners } from "../data/queries";
import type { Field, OptionColor, ProjectOwner } from "../data/types";
import { ProjectStatusIcon } from "./glyphs";

interface Membership {
  itemId: string;
  project: {
    id: string;
    title: string;
    number: number;
    owner: ProjectOwner;
    viewerCanUpdate: boolean;
  };
  status: { optionId: string; name: string; color: OptionColor } | null;
  statusField: Field | null;
}

const MEMBERSHIP = `id isArchived
  project { id title number viewerCanUpdate owner { __typename ... on Organization { id login } ... on User { id login } }
    ${STATUS_FIELD} }
  status: fieldValueByName(name: "Status") { ... on ProjectV2ItemFieldSingleSelectValue { optionId name color } }`;
const QUERY = `query IssueProjects($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) { issueOrPullRequest(number: $number) {
    ... on Issue { id projectItems(first: 20) { nodes { ${MEMBERSHIP} } } }
    ... on PullRequest { id projectItems(first: 20) { nodes { ${MEMBERSHIP} } } }
  } }
}`;

export function ProjectsCard({
  owner,
  repo,
  number,
}: {
  owner: string;
  repo: string;
  number: number;
}) {
  const qc = useQueryClient();
  const key = ["projects", "memberships", owner, repo, number] as const;
  const q = useQuery({
    queryKey: key,
    queryFn: async () => {
      const r = await graph<{
        repository: {
          issueOrPullRequest: {
            id: string;
            projectItems: {
              nodes: {
                id: string;
                isArchived: boolean;
                project: Membership["project"] & { statusField: Field | null };
                status: Membership["status"];
              }[];
            };
          } | null;
        } | null;
      }>(QUERY, { owner, repo, number });
      const node = r.repository?.issueOrPullRequest;
      return {
        contentId: node?.id ?? null,
        memberships: (node?.projectItems.nodes ?? [])
          .filter((n) => !n.isArchived)
          .map((n) => ({
            itemId: n.id,
            project: n.project,
            status: n.status?.optionId ? n.status : null,
            statusField: n.project.statusField?.id ? n.project.statusField : null,
          })) as Membership[],
      };
    },
  });
  const owners = useProjectOwners();
  const ownerProjects = useQuery({
    ...ownerProjectsQuery(owner),
    enabled: !!owners.data,
  });
  const addable: PickerItem[] = useMemo(() => {
    const member = new Set((q.data?.memberships ?? []).map((m) => m.project.id));
    return (ownerProjects.data ?? [])
      .filter((p) => !p.closed && p.viewerCanUpdate && !member.has(p.id))
      .map((p) => ({
        id: p.id,
        label: p.title,
        icon: <SquareKanban className="size-3.5 text-(--color-fg-faint)" />,
      }));
  }, [ownerProjects.data, q.data]);

  return (
    <Card variant="surface" className="p-3">
      <SectionHeader
        icon={<SquareKanban className="size-3" />}
        title="Projects"
        picker={
          addable.length > 0 && q.data?.contentId ? (
            <SidebarPicker
              title="Add to project"
              ariaLabel="Add to project"
              items={addable}
              selectedIds={new Set()}
              loading={ownerProjects.isPending}
              closeOnSelect
              onToggle={async (projectId) => {
                try {
                  await graph(
                    `mutation AddProjectV2ItemById($input: AddProjectV2ItemByIdInput!) { addProjectV2ItemById(input: $input) { item { id } } }`,
                    {
                      input: { projectId, contentId: q.data!.contentId },
                    },
                  );
                } catch (e) {
                  toast.error(errorText(e, "Couldn't add it to the project"));
                  return;
                }
                await qc.invalidateQueries({ queryKey: key });
                void qc.invalidateQueries({ queryKey: projectKeys.items(projectId) });
              }}
            />
          ) : undefined
        }
      />
      <div className="mt-2 flex flex-col gap-0.5">
        {q.isPending ? (
          <SectionEmpty>Loading…</SectionEmpty>
        ) : !q.data ? (
          <div role="alert" className="flex items-center gap-2 text-ui text-destructive">
            <span className="min-w-0 flex-1">{errorText(q.error, "Couldn't load projects")}</span>
            <Button size="xs" variant="secondary" onClick={() => void q.refetch()}>
              Try again
            </Button>
          </div>
        ) : !q.data.memberships.length ? (
          <SectionEmpty>Not in any project.</SectionEmpty>
        ) : (
          q.data.memberships.map((m) => (
            <div key={m.itemId} className="flex h-7 items-center gap-2 text-ui">
              <Link
                to="/projects/$kind/$login/$number"
                params={{
                  kind: ownerKind(m.project.owner),
                  login: m.project.owner.login,
                  number: String(m.project.number),
                }}
                search={{ item: m.itemId } as never}
                className="min-w-0 flex-1 truncate rounded-sm outline-none hover:underline focus-visible:ring-1 focus-visible:ring-ring"
              >
                {m.project.title}
              </Link>
              {m.statusField?.options ? (
                <SidebarPicker
                  title="Status"
                  ariaLabel={`Status in ${m.project.title}`}
                  items={m.statusField.options.map((o) => ({
                    id: o.id,
                    label: o.name,
                    icon: <ProjectStatusIcon field={m.statusField!} optionId={o.id} />,
                  }))}
                  selectedIds={new Set(m.status ? [m.status.optionId] : [])}
                  closeOnSelect
                  quickKeys
                  disabled={!m.project.viewerCanUpdate}
                  onToggle={async (optionId, next) => {
                    const field = m.statusField!;
                    const option = field.options!.find((o) => o.id === optionId)!;
                    const before = m.status;
                    qc.setQueryData(
                      key,
                      (d: typeof q.data) =>
                        d && {
                          ...d,
                          memberships: d.memberships.map((x) =>
                            x.itemId === m.itemId
                              ? {
                                  ...x,
                                  status: next
                                    ? { optionId, name: option.name, color: option.color }
                                    : null,
                                }
                              : x,
                          ),
                        },
                    );
                    try {
                      await setItemField(
                        m.project.id,
                        m.itemId,
                        field,
                        next ? { kind: "option", optionId } : null,
                      );
                      void qc.invalidateQueries({ queryKey: projectKeys.items(m.project.id) });
                    } catch (e) {
                      qc.setQueryData(
                        key,
                        (d: typeof q.data) =>
                          d && {
                            ...d,
                            memberships: d.memberships.map((x) =>
                              x.itemId === m.itemId ? { ...x, status: before } : x,
                            ),
                          },
                      );
                      toast.error(errorText(e, "Couldn't change the status"));
                      void qc.invalidateQueries({ queryKey: key });
                    }
                  }}
                  trigger={
                    <button
                      type="button"
                      className="flex h-6 shrink-0 items-center gap-1.5 rounded-md px-1.5 text-caption text-muted-foreground outline-none transition-colors duration-120 hover:bg-accent hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none"
                    >
                      <ProjectStatusIcon field={m.statusField} optionId={m.status?.optionId} />
                      {m.status?.name ?? "No status"}
                    </button>
                  }
                />
              ) : (
                <span className="text-caption text-muted-foreground">{m.status?.name}</span>
              )}
            </div>
          ))
        )}
      </div>
    </Card>
  );
}
