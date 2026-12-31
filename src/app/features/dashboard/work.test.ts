import { describe, expect, test } from "bun:test";
import { flattenWork, nextWorkPage, PAGE_SIZE, parseWorkPage, type WorkPage } from "./hooks";
import { type RawWorkPr, requestedTeams, toWorkMeta } from "./workMeta";

const row = (id: number, pr = false) => ({
  id,
  node_id: `N${id}`,
  number: id,
  title: `Row ${id}`,
  html_url: "https://github.com/o/r/issues/1",
  repository_url: "https://api.github.com/repos/o/r",
  state: "open",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  comments: 0,
  user: { login: "a", avatar_url: "" },
  ...(pr && { pull_request: { url: "" } }),
});
const page = (total: number, ids: number[], incomplete = false): WorkPage =>
  parseWorkPage({
    total_count: total,
    incomplete_results: incomplete,
    items: ids.map((id) => row(id)),
  });

describe("your work paging", () => {
  test("reads the repository and kind from a search row", () => {
    const parsed = parseWorkPage({
      total_count: 1,
      incomplete_results: false,
      items: [row(1, true)],
    });
    expect(parsed.items[0]).toMatchObject({ ownerRepo: { owner: "o", repo: "r" }, isPr: true });
  });

  test("asks for pages until every row is loaded, up to GitHub's limit", () => {
    const full = page(PAGE_SIZE + 1, [1]);
    expect(nextWorkPage(full, [full])).toBe(2);
    expect(nextWorkPage(full, [full, full])).toBeUndefined();
    const huge = page(5000, [1]);
    const pages = Math.ceil(1000 / PAGE_SIZE);
    expect(nextWorkPage(huge, Array(pages).fill(huge))).toBeUndefined();
    expect(nextWorkPage(page(90, []), [full])).toBeUndefined();
  });

  test("keeps the true total and drops rows that arrive twice", () => {
    const flat = flattenWork({ pages: [page(61, [1, 2]), page(60, [2, 3], true)] });
    expect(flat.items.map((item) => item.id)).toEqual([1, 2, 3]);
    expect(flat.total).toBe(60);
    expect(flat.incomplete).toBe(true);
  });
});

const raw = (reviewers: unknown[]) =>
  ({
    id: "N1",
    headRefName: "f",
    baseRefName: "main",
    state: "OPEN",
    mergeable: "CONFLICTING",
    reviewDecision: null,
    latestOpinionatedReviews: null,
    commits: { nodes: [] },
    reviewRequests: { nodes: reviewers.map((requestedReviewer) => ({ requestedReviewer })) },
  }) as RawWorkPr;

describe("your work details", () => {
  test("names the team only when you weren't asked yourself", () => {
    const team = { __typename: "Team", name: "Core" };
    expect(requestedTeams(raw([team]))).toEqual(["Core"]);
    expect(requestedTeams(raw([team, { __typename: "User", isViewer: true }]))).toEqual([]);
  });

  test("keeps readable rows when another is refused", () => {
    const rows = toWorkMeta([null, raw([])]);
    expect([...rows.keys()]).toEqual(["N1"]);
    expect(rows.get("N1")?.conflicting).toBe(true);
  });
});
