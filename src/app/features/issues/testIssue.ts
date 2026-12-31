import type { RepoIssue } from "./schemas";

/** An issue for tests, with only what matters spelled out. */
export const testIssue = (number: number, patch: Partial<RepoIssue> = {}): RepoIssue => ({
  ...({
    id: number,
    node_id: `I_${number}`,
    number,
    title: `Issue ${number}`,
    body: "",
    state: "open",
    state_reason: null,
    comments: 0,
    labels: [],
    assignees: [],
    milestone: null,
    type: null,
    reactions: {},
    user: { login: "ann", avatar_url: "" },
    // Higher numbers are newer.
    created_at: new Date(Date.UTC(2026, 0, 1) + number * 60_000).toISOString(),
    updated_at: new Date(Date.UTC(2026, 0, 1) + number * 60_000).toISOString(),
  } as unknown as RepoIssue),
  ...patch,
});
