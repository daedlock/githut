import type { RepoMilestone, RepoTeam } from "@/app/features/pulls/pickers";

/** What the new pull request form holds. */
export type PullFields = {
  title: string;
  body: string;
  reviewers: string[];
  teams: RepoTeam[];
  assignees: string[];
  labels: string[];
  milestone: RepoMilestone | null;
  maintainerCanModify: boolean;
};

/** Only what was changed is stored, so new commits still update an untouched title. */
export function readDraft(stored: string): Partial<PullFields> {
  try {
    return stored ? (JSON.parse(stored) as Partial<PullFields>) : {};
  } catch {
    return {};
  }
}

/** The draft with some fields changed. An undefined one is untouched again; none left is "". */
export function patchDraft(stored: string, patch: Partial<PullFields>): string {
  const next = JSON.stringify({ ...readDraft(stored), ...patch });
  return next === "{}" ? "" : next;
}
