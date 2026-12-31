import { useQuery } from "@tanstack/react-query";
import { Users } from "lucide-react";
import { type ComponentProps, useMemo, useState } from "react";
import { z } from "zod";
import { IssueStateIcon } from "@/app/features/issues/components/IssueStateIcon";
import { type PickerItem, SidebarPicker } from "@/app/features/pulls/components/SidebarPicker";
import {
  knownReviewerItemsForQuery,
  type RepoMilestone,
  type RepoTeam,
  reviewerAvatarForLogin,
  reviewerDisplayLogin,
  reviewerLoginForInput,
  useGitHubUserSearch,
  useRepoCollaborators,
  useRepoLabels,
  useRepoMilestones,
  useRepoTeams,
} from "@/app/features/pulls/pickers";
import { useDebouncedValue } from "@/app/hooks/useDebouncedValue";
import { getGitHubClient } from "@/app/lib/github/client";

// The property pickers, shared by the pull request's sidebar and the page that
// creates one. They only know what is selected; the caller decides what a change does.

type Target = { owner: string; repo: string };
type Shell = Pick<ComponentProps<typeof SidebarPicker>, "disabled" | "trigger" | "align">;

const TEAM = "team:";

export function ReviewersPicker({
  owner,
  repo,
  author,
  reviewers,
  teams,
  onReviewer,
  onTeam,
  ...shell
}: Target &
  Shell & {
    /** Nobody can review their own pull request. */
    author: string | undefined;
    reviewers: string[];
    teams: RepoTeam[];
    onReviewer: (login: string, next: boolean) => void;
    onTeam: (team: RepoTeam, next: boolean) => void;
  }) {
  const [query, setQuery] = useState("");
  const collaborators = useRepoCollaborators(owner, repo);
  const repoTeams = useRepoTeams(owner, repo).data;
  const found = useGitHubUserSearch(useDebouncedValue(query, 300)).data;

  const allTeams = useMemo(() => {
    const bySlug = new Map([...teams, ...(repoTeams ?? [])].map((team) => [team.slug, team]));
    return [...bySlug.values()];
  }, [teams, repoTeams]);

  const items = useMemo(() => {
    const people = new Map<string, PickerItem>();
    const add = (item: PickerItem) => {
      if (item.id !== author && !people.has(item.id)) people.set(item.id, item);
    };
    const addLogin = (login: string, avatarUrl?: string) =>
      add({ id: login, label: login, avatarUrl: avatarUrl ?? reviewerAvatarForLogin(login) });

    for (const actor of knownReviewerItemsForQuery(query)) add(actor);
    for (const login of reviewers) addLogin(reviewerDisplayLogin(login));
    for (const person of collaborators.data ?? []) addLogin(person.login, person.avatar_url);
    for (const user of found ?? [])
      if (user.type !== "Organization") addLogin(user.login, user.avatar_url);
    const typed = reviewerLoginForInput(query);
    if (typed) addLogin(typed);

    const grouped = allTeams.length > 0;
    return [
      ...allTeams.map((team) => ({
        id: `${TEAM}${team.slug}`,
        label: team.name,
        description: team.slug,
        icon: <Users className="size-3.5 text-muted-foreground" />,
        group: "Teams",
      })),
      ...[...people.values()].map((item) => ({ ...item, group: grouped ? "People" : undefined })),
    ];
  }, [allTeams, author, collaborators.data, found, query, reviewers]);

  const selected = useMemo(
    () =>
      new Set([
        ...reviewers.flatMap((login) => [login, reviewerDisplayLogin(login)]),
        ...teams.map((team) => `${TEAM}${team.slug}`),
      ]),
    [reviewers, teams],
  );

  return (
    <SidebarPicker
      title="Request a review"
      ariaLabel="Edit reviewers"
      items={items}
      selectedIds={selected}
      loading={collaborators.isPending && items.length === 0}
      emptyText="No matching people"
      onQueryChange={setQuery}
      onToggle={(id, next) => {
        const team = id.startsWith(TEAM) && allTeams.find((t) => `${TEAM}${t.slug}` === id);
        if (team) onTeam(team, next);
        else onReviewer(id, next);
      }}
      {...shell}
    />
  );
}

export function AssigneesPicker({
  owner,
  repo,
  selected,
  onToggle,
  ...shell
}: Target & Shell & { selected: string[]; onToggle: (login: string, next: boolean) => void }) {
  const people = useRepoCollaborators(owner, repo);
  const items = useMemo(
    () =>
      (people.data ?? []).map((p) => ({ id: p.login, label: p.login, avatarUrl: p.avatar_url })),
    [people.data],
  );
  return (
    <SidebarPicker
      title="Assign people"
      ariaLabel="Edit assignees"
      items={items}
      selectedIds={new Set(selected)}
      loading={people.isPending}
      emptyText={people.isError ? "Couldn't load the people" : "No one can be assigned"}
      onToggle={onToggle}
      {...shell}
    />
  );
}

export function LabelsPicker({
  owner,
  repo,
  selected,
  onToggle,
  ...shell
}: Target & Shell & { selected: string[]; onToggle: (name: string, next: boolean) => void }) {
  const labels = useRepoLabels(owner, repo);
  const items = useMemo(
    () =>
      (labels.data ?? []).map((label) => ({
        id: label.name,
        label: label.name,
        description: label.description,
        color: label.color,
      })),
    [labels.data],
  );
  return (
    <SidebarPicker
      title="Apply labels"
      ariaLabel="Edit labels"
      items={items}
      selectedIds={new Set(selected)}
      loading={labels.isPending}
      emptyText={labels.isError ? "Couldn't load the labels" : "No labels"}
      onToggle={onToggle}
      {...shell}
    />
  );
}

export function MilestonePicker({
  owner,
  repo,
  selectedId,
  onChange,
  ...shell
}: Target &
  Shell & {
    selectedId: number | undefined;
    onChange: (milestone: RepoMilestone | null) => void;
  }) {
  // Few pull requests have one: only look them up once the picker opens.
  const [opened, setOpened] = useState(false);
  const milestones = useRepoMilestones(owner, repo, opened);
  const items = useMemo(
    () => (milestones.data ?? []).map((m) => ({ id: String(m.id), label: m.title })),
    [milestones.data],
  );
  return (
    <SidebarPicker
      title="Set the milestone"
      ariaLabel="Edit milestone"
      items={items}
      selectedIds={new Set(selectedId === undefined ? [] : [String(selectedId)])}
      loading={milestones.isPending}
      emptyText={milestones.isError ? "Couldn't load the milestones" : "No open milestones"}
      closeOnSelect
      onOpenChange={(open) => open && setOpened(true)}
      onToggle={(id, next) =>
        onChange(next ? (milestones.data?.find((m) => String(m.id) === id) ?? null) : null)
      }
      {...shell}
    />
  );
}

const FoundIssuesSchema = z.object({
  items: z.array(z.object({ number: z.number(), title: z.string() })),
});

/** Issues this pull request closes, searched on GitHub as you type. */
export function LinkedIssuesPicker({
  owner,
  repo,
  linked,
  onToggle,
  ...shell
}: Target &
  Shell & {
    linked: { number: number; title: string }[];
    onToggle: (issue: { number: number; title: string }, next: boolean) => void;
  }) {
  const [opened, setOpened] = useState(false);
  const [query, setQuery] = useState("");
  const term = useDebouncedValue(query.trim(), 300);
  const found = useQuery({
    queryKey: ["pulls", "linkable-issues", owner, repo, term],
    enabled: opened,
    staleTime: 60_000,
    placeholderData: (previous) => previous,
    queryFn: async () => {
      const res = await getGitHubClient().request("GET /search/issues", {
        q: `repo:${owner}/${repo} is:issue is:open ${term.replace(/^#/, "")}`.trim(),
        sort: "updated",
        per_page: 20,
      });
      return FoundIssuesSchema.parse(res.data).items;
    },
  });
  const issues = useMemo(
    () => [
      ...linked,
      ...(found.data ?? []).filter((issue) => !linked.some((l) => l.number === issue.number)),
    ],
    [found.data, linked],
  );
  return (
    <SidebarPicker
      title="Link an issue"
      ariaLabel="Link an issue"
      placeholder="Find an open issue…"
      // The number is part of the label, so typing it matches too.
      items={issues.map((issue) => ({
        id: String(issue.number),
        label: `#${issue.number} ${issue.title}`,
        icon: <IssueStateIcon state="open" />,
      }))}
      selectedIds={new Set(linked.map((issue) => String(issue.number)))}
      loading={found.isPending && linked.length === 0}
      emptyText={found.isError ? "Couldn't search the issues" : "No open issues match"}
      onQueryChange={setQuery}
      onOpenChange={(open) => open && setOpened(true)}
      onToggle={(id, next) => {
        const issue = issues.find((i) => String(i.number) === id);
        if (issue) onToggle(issue, next);
      }}
      {...shell}
    />
  );
}
