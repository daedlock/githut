import { expect, test } from "bun:test";
import {
  latestCommentHash,
  type Notification,
  notificationNumber,
  notificationTarget,
  parseCheckSuiteTitle,
} from "./api";
import { parseSubject, subjectsQuery } from "./subjects";
import { entryForPage, neighbourEntry, triageEntries } from "./triageSession";

const API = "https://api.github.com/repos/acme/api";
const thread = (type: string, url: string | null, latest: string | null = null, title = "T") =>
  ({
    id: `${type}-${url}`,
    unread: true,
    reason: "mention",
    updated_at: "2026-10-17T10:00:00Z",
    last_read_at: null,
    subject: { title, type, url, latest_comment_url: latest },
    repository: { full_name: "acme/api", html_url: "https://github.com/acme/api" },
  }) as Notification;

test("threads open on their newest comment", () => {
  const issue = thread("Issue", `${API}/issues/7`, `${API}/issues/comments/99`);
  expect(latestCommentHash(issue)).toBe("#issuecomment-99");
  expect(notificationTarget(issue)).toEqual({
    href: "/acme/api/issues/7#issuecomment-99",
    internal: true,
  });
  const review = thread("PullRequest", `${API}/pulls/8`, `${API}/pulls/comments/5`);
  expect(notificationTarget(review).href).toBe("/acme/api/pull/8#discussion_r5");
  // GitHub points at the item itself when there is no comment yet.
  const fresh = thread("PullRequest", `${API}/pulls/8`, `${API}/pulls/8`);
  expect(notificationTarget(fresh).href).toBe("/acme/api/pull/8");
});

test("releases and CI runs stay inside GitHut, the rest go to GitHub", () => {
  const release = thread("Release", `${API}/releases/12`);
  expect(notificationTarget(release).href).toBe("/acme/api/releases");
  expect(notificationTarget(release, "v1/2").href).toBe("/acme/api/releases/tag/v1%2F2");
  const ci = thread("CheckSuite", null, null, "CI workflow run failed for feat/x branch");
  expect(parseCheckSuiteTitle(ci.subject.title)).toMatchObject({ branch: "feat/x" });
  expect(notificationTarget(ci)).toEqual({
    href: "/acme/api/actions?branch=feat%2Fx",
    internal: true,
  });
  const discussion = thread("Discussion", `${API}/discussions/3`);
  expect(notificationNumber(discussion)).toBe(3);
  expect(notificationTarget(discussion)).toMatchObject({
    href: "https://github.com/acme/api/discussions/3",
    internal: false,
  });
});

test("the subject query asks for each thread once under its own alias", () => {
  const { query, variables } = subjectsQuery([
    { repo: "acme/api", number: 7, kind: "item" },
    { repo: "acme/web", number: 8, kind: "discussion" },
  ]);
  expect(query).toContain(
    "s0: repository(owner: $o0, name: $r0) { item: issueOrPullRequest(number: $n0)",
  );
  expect(query).toContain("s1: repository(owner: $o1, name: $r1) { item: discussion(number: $n1)");
  expect(variables).toMatchObject({ o0: "acme", r0: "api", n0: 7, r1: "web", n1: 8 });
});

test("subject states: merged and draft win over open and closed", () => {
  const pr = { __typename: "PullRequest", state: "MERGED", isDraft: false };
  expect(parseSubject(pr)).toEqual({ kind: "pull", state: "merged" });
  expect(parseSubject({ ...pr, state: "OPEN", isDraft: true })).toEqual({
    kind: "pull",
    state: "draft",
  });
  expect(
    parseSubject({ __typename: "Issue", state: "CLOSED", stateReason: "NOT_PLANNED" }),
  ).toEqual({
    kind: "issue",
    state: "closed",
    reason: "NOT_PLANNED",
  });
  expect(parseSubject(null)).toBeNull(); // a repository you can't see
});

test("moving through a session skips what is no longer in the Inbox", () => {
  const rows = [
    thread("Issue", `${API}/issues/1`),
    thread("Discussion", `${API}/discussions/2`),
    thread("Issue", `${API}/issues/3`),
    thread("PullRequest", `${API}/pulls/4`),
  ];
  const entries = triageEntries(rows);
  expect(entries).toHaveLength(3); // the discussion opens on GitHub
  const [one, three, four] = entries as [
    (typeof entries)[0],
    (typeof entries)[0],
    (typeof entries)[0],
  ];
  const remaining = new Set([one.id, four.id]);
  expect(neighbourEntry(entries, one.id, remaining, 1)).toEqual(four);
  expect(neighbourEntry(entries, four.id, remaining, -1)).toEqual(one);
  expect(neighbourEntry(entries, four.id, remaining, 1)).toBeUndefined();
  const session = { entries, opened: [three.id] };
  expect(entryForPage(session, "/acme/api/issues/3")).toEqual(three);
  expect(entryForPage(session, "/acme/api/issues/1")).toBeUndefined();
});
