import type { QueryClient } from "@tanstack/react-query";
import { ownerProjectsQuery, repoProjectsQuery } from "@/app/features/projects/data/queries";
import type { ProjectSummary } from "@/app/features/projects/data/types";
import { repoQueryOptions } from "@/app/hooks/useRepo";
import { describeError } from "@/app/lib/github/errors";
import { draftKey, draftPage } from "@/app/stores/drafts";
import type { NewIssueSearch } from "./newIssueSearch";
import { type Milestone, milestonesQueryOptions } from "./repoData";
import { type FormValues, type IssueTemplate, initialValues } from "./templates";

/** The template name of an issue written without one. */
export const BLANK = "blank";

export type Draft = {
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
export const unique = (items: string[]) => [...new Set(items)];

export function startingDraft(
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
export function draftSlot(
  owner: string,
  repo: string,
  file: string,
  search: NewIssueSearch,
): string {
  const { template: _, ...given } = search;
  const link = Object.entries(given)
    .filter(([, value]) => value != null)
    .map(([key, value]) => `${key}=${value}`)
    .sort()
    .join("&");
  return draftKey(draftPage(owner, repo, 0), `new:${file}${link && `?${link}`}`);
}

// ─── Names to things ───────────────────────────────────────────────────────

export const findMilestone = (milestones: Milestone[] | undefined, wanted: string) =>
  milestones?.find((m) => String(m.number) === wanted || m.title === wanted);

/** The projects the issue goes in: the ones picked, or else the template's own. */
export const chosenProjects = (
  projects: ProjectSummary[],
  picked: string[] | null,
  template: string[] | undefined,
) =>
  projects.filter((p) =>
    picked
      ? picked.includes(p.id)
      : template?.includes(`${p.owner.login}/${p.number}`.toLowerCase()),
  );

/** Something the issue asks for can't be set; `without` names what to leave out. */
export class UnresolvedProperty extends Error {
  constructor(
    message: string,
    readonly without?: "milestone" | "projects",
  ) {
    super(message);
  }
}

/**
 * Everything the draft names, looked up before the issue is created: a list
 * still loading would otherwise drop it without a word.
 */
export async function resolveProperties(
  qc: QueryClient,
  owner: string,
  repo: string,
  draft: Draft,
  templateProjects: string[] | undefined,
): Promise<{ canSet: boolean; milestone?: Milestone; projects: ProjectSummary[] }> {
  const wantsProjects = !!(draft.projects ?? templateProjects)?.length;
  const nothing = { canSet: false, projects: [] };
  if (
    !draft.labels.length &&
    !draft.assignees.length &&
    !draft.milestone &&
    !draft.type &&
    !wantsProjects
  )
    return nothing;

  const repository = await qc.ensureQueryData(repoQueryOptions(owner, repo)).catch((error) => {
    throw new UnresolvedProperty(`Couldn't load this repository. ${describeError(error)}`);
  });
  if (!repository.permissions?.triage && !repository.permissions?.push) return nothing;

  const [milestone, projects] = await Promise.all([
    draft.milestone ? resolveMilestone(qc, owner, repo, draft.milestone) : undefined,
    wantsProjects ? resolveProjects(qc, owner, repo, draft.projects, templateProjects) : [],
  ]);
  return { canSet: true, milestone, projects };
}

async function resolveMilestone(qc: QueryClient, owner: string, repo: string, wanted: string) {
  const options = milestonesQueryOptions(owner, repo);
  let found: Milestone | undefined;
  try {
    found =
      findMilestone(await qc.ensureQueryData(options), wanted) ??
      // It may be newer than the list.
      findMilestone(await qc.fetchQuery({ ...options, staleTime: 0 }), wanted);
  } catch (error) {
    throw new UnresolvedProperty(
      `Couldn't load the milestone "${wanted}". ${describeError(error)}`,
      "milestone",
    );
  }
  if (!found)
    throw new UnresolvedProperty(
      `This repository has no milestone called "${wanted}".`,
      "milestone",
    );
  return found;
}

async function resolveProjects(
  qc: QueryClient,
  owner: string,
  repo: string,
  picked: string[] | null,
  template: string[] | undefined,
) {
  const lists = await Promise.allSettled([
    qc.ensureQueryData(repoProjectsQuery(owner, repo)),
    qc.ensureQueryData(ownerProjectsQuery(owner)),
  ]);
  const byId = new Map(
    lists
      .flatMap((list) => (list.status === "fulfilled" ? list.value : []))
      .filter((p) => !p.closed && !p.template && p.viewerCanUpdate)
      .map((p) => [p.id, p] as const),
  );
  const found = chosenProjects([...byId.values()], picked, template);
  const failed = lists.find((list) => list.status === "rejected");
  // With both lists loaded, a missing one is closed or not the viewer's to add to.
  if (failed && found.length < new Set(picked ?? template).size)
    throw new UnresolvedProperty(
      `Couldn't load the projects this issue goes in. ${describeError(failed.reason)}`,
      "projects",
    );
  return found;
}
