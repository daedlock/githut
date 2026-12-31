// Every issue cache key in one place, so writes can't drift from reads.
//
// `all` holds the recently updated issues the breadcrumb picker shows. Lists
// and counts nest under it: pass `exact: true` when only the recents are meant.
export const issueKeys = {
  all: (owner: string, repo: string) => ["repo-issues", owner, repo] as const,
  lists: (owner: string, repo: string) => ["repo-issues", owner, repo, "list"] as const,
  counts: (owner: string, repo: string) => ["repo-issues", owner, repo, "count"] as const,
  detail: (owner: string, repo: string, issueNumber: number | undefined) =>
    ["repo-issue", owner, repo, issueNumber] as const,
  comments: (owner: string, repo: string, issueNumber: number | undefined) =>
    ["repo-issue-comments", owner, repo, issueNumber] as const,
  meta: (owner: string, repo: string, issueNumber: number | undefined) =>
    ["repo-issue-meta", owner, repo, issueNumber] as const,
  timeline: (owner: string, repo: string, issueNumber: number | undefined) =>
    ["repo-issue-timeline", owner, repo, issueNumber] as const,
  milestones: (owner: string, repo: string) => ["repo-milestones", owner, repo] as const,
  assignable: (owner: string, repo: string) => ["repo-assignable", owner, repo] as const,
  types: (owner: string, repo: string) => ["repo-issue-types", owner, repo] as const,
  pinned: (owner: string, repo: string) => ["repo-pinned-issues", owner, repo] as const,
  templates: (owner: string, repo: string) => ["repo-issue-templates", owner, repo] as const,
};
