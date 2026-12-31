import { afterEach, beforeEach, expect, test } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { ownerProjectsQuery, repoProjectsQuery } from "@/app/features/projects/data/queries";
import { repoQueryOptions } from "@/app/hooks/useRepo";
import { useAuthStore } from "@/app/stores/auth";
import { issueKeys } from "./keys";
import {
  type Draft,
  draftSlot,
  resolveProperties,
  startingDraft,
  type UnresolvedProperty,
} from "./newIssueDraft";
import type { NewIssueSearch } from "./newIssueSearch";

const originalFetch = globalThis.fetch;
let qc: QueryClient;
/** Answers every request; a Response with an error status fails it. */
let answer: () => Response;
beforeEach(() => {
  useAuthStore.setState({ token: "new-issue-test-token" });
  qc = new QueryClient();
  answer = () => Response.json({ message: "Broken" }, { status: 422 });
  globalThis.fetch = (async () => answer()) as unknown as typeof fetch;
  allow({ triage: true });
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  useAuthStore.setState({ token: null });
  qc.clear();
});

const allow = (permissions: object) =>
  qc.setQueryData(repoQueryOptions("o", "r").queryKey, { permissions } as never);
const draft = (patch: Partial<Draft> = {}): Draft => ({
  ...startingDraft({}, undefined, ""),
  ...patch,
});
const resolve = (d: Draft, projects?: string[]) => resolveProperties(qc, "o", "r", d, projects);
const problem = (d: Draft, projects?: string[]) =>
  resolve(d, projects).then(
    () => null,
    (error: UnresolvedProperty) => error,
  );
const milestone = (number: number, title: string) => ({
  id: number,
  number,
  title,
  state: "open",
  due_on: null,
  open_issues: 0,
  closed_issues: 0,
});
const project = (number: number, patch = {}) => ({
  id: `P_${number}`,
  number,
  owner: { login: "O" },
  closed: false,
  template: false,
  viewerCanUpdate: true,
  ...patch,
});
const setProjects = (owned: unknown[], linked: unknown[]) => {
  qc.setQueryData(ownerProjectsQuery("o").queryKey, owned as never);
  qc.setQueryData(repoProjectsQuery("o", "r").queryKey, linked as never);
};

test("each prefilled link has its own draft, and the plain form keeps its old one", () => {
  const slot = (search: NewIssueSearch) => draftSlot("o", "r", "bug.yml", search);
  expect(slot({ title: "A" })).not.toBe(slot({ title: "B" }));
  expect(slot({ title: "A", body: "x" })).toBe(
    slot({ body: "x", title: "A", template: "bug.yml" }),
  );
  // Stored drafts are found by this: changing it loses them.
  expect(slot({ template: "bug.yml" })).toEndWith("new:bug.yml");
});

test("a milestone is waited for, by number or title", async () => {
  answer = () => Response.json([milestone(3, "v1")]);
  expect((await resolve(draft({ milestone: "v1" }))).milestone?.number).toBe(3);
  expect((await resolve(draft({ milestone: "3" }))).milestone?.number).toBe(3);
});

test("a milestone newer than the cached list is still found", async () => {
  qc.setQueryData(issueKeys.milestones("o", "r"), [milestone(3, "v1")]);
  answer = () => Response.json([milestone(3, "v1"), milestone(4, "v2")]);
  expect((await resolve(draft({ milestone: "v2" }))).milestone?.number).toBe(4);
});

test("a milestone that can't be loaded or doesn't exist stops the issue", async () => {
  expect(await problem(draft({ milestone: "v1" }))).toMatchObject({ without: "milestone" });
  answer = () => Response.json([]);
  const missing = await problem(draft({ milestone: "v1" }));
  expect(missing?.message).toBe('This repository has no milestone called "v1".');
});

test("a template's projects apply until others are picked", async () => {
  setProjects([project(1), project(2, { closed: true })], [project(1), project(3)]);
  const ids = async (d: Draft) => (await resolve(d, ["o/1", "o/2"])).projects.map((p) => p.id);
  expect(await ids(draft())).toEqual(["P_1"]);
  expect(await ids(draft({ projects: ["P_3"] }))).toEqual(["P_3"]);
  expect(await ids(draft({ projects: [], labels: ["bug"] }))).toEqual([]);
});

test("projects that can't be loaded stop the issue, unless all were found anyway", async () => {
  expect(await problem(draft(), ["o/1"])).toMatchObject({ without: "projects" });
  qc.setQueryData(repoProjectsQuery("o", "r").queryKey, [project(1)] as never);
  expect((await resolve(draft(), ["o/1"])).projects).toHaveLength(1);
  expect(await problem(draft(), ["o/1", "o/4"])).toMatchObject({ without: "projects" });
});

test("who may set nothing isn't held up by it; unknown permissions are waited for", async () => {
  allow({ pull: true });
  expect(await resolve(draft({ milestone: "v1" }))).toEqual({ canSet: false, projects: [] });
  qc.clear();
  expect(await resolve(draft())).toEqual({ canSet: false, projects: [] });
  expect((await problem(draft({ labels: ["bug"] })))?.message).toStartWith(
    "Couldn't load this repository.",
  );
});
