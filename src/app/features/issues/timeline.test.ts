import { describe, expect, test } from "bun:test";
import type { IssueMeta } from "./meta";
import { applyRelation } from "./meta";
import { quoted } from "./quote";
import { parseIssueReference, type RelatedItem, relatedLabel } from "./relations";
import { buildFeed, type IssueEvent, itemTypeName, type RawEvent, toIssueEvent } from "./timeline";

const ann = { login: "ann", avatarUrl: "" };
const time = (minute: number) => new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString();
const label = (minute: number, name: string, added = true, actor = ann): IssueEvent => ({
  id: `${minute}-${name}`,
  at: time(minute),
  actor,
  type: "label",
  added,
  label: { name, color: "ff0000" },
});
const item = (id: string, patch: Partial<RelatedItem> = {}) =>
  ({ id, number: 1, title: id, state: "OPEN", repository: "o/r", ...patch }) as RelatedItem;
const shape = (feed: ReturnType<typeof buildFeed<{ created_at: string }>>) =>
  feed.map((f) => (f.kind === "comment" ? "comment" : f.events.length));

describe("buildFeed", () => {
  test("folds one person's quick changes into a line", () => {
    expect(shape(buildFeed([], [label(0, "a"), label(1, "b")]))).toEqual([2]);
    expect(
      shape(buildFeed([], [label(0, "a"), label(1, "b", true, { login: "bob", avatarUrl: "" })])),
    ).toEqual([1, 1]);
    expect(shape(buildFeed([], [label(0, "a"), label(61, "b")]))).toEqual([1, 1]);
  });
  test("a comment keeps its place and splits the run", () => {
    const comments = [{ created_at: time(1) }];
    expect(shape(buildFeed(comments, [label(0, "a"), label(2, "b")]))).toEqual([1, "comment", 1]);
  });
  test("a label added and taken off again says nothing", () => {
    expect(buildFeed([], [label(0, "a"), label(1, "a", false)])).toEqual([]);
  });
  test("renames in a row become one, from the first name to the last", () => {
    const renamed = (minute: number, from: string, to: string): IssueEvent => ({
      id: `${minute}`,
      at: time(minute),
      actor: ann,
      type: "renamed",
      from,
      to,
    });
    const [row] = buildFeed([], [renamed(0, "A", "B"), renamed(1, "B", "C")]);
    expect(row).toMatchObject({ events: [{ from: "A", to: "C" }] });
    expect(buildFeed([], [renamed(0, "A", "B"), renamed(1, "B", "A")])).toEqual([]);
  });
  test("doesn't say twice that it is a duplicate", () => {
    const of = item("x");
    const base = { at: time(0), actor: ann };
    const feed = buildFeed(
      [],
      [
        { ...base, id: "1", type: "duplicate", added: true, of },
        {
          ...base,
          id: "2",
          type: "closed",
          reason: "DUPLICATE",
          by: null,
          commit: null,
          duplicateOf: of,
        },
      ],
    );
    expect(feed).toHaveLength(1);
    expect(feed[0]).toMatchObject({ events: [{ type: "closed" }] });
  });
});

describe("toIssueEvent", () => {
  const raw = (__typename: string, fields = {}): RawEvent => ({
    __typename,
    id: "e",
    createdAt: time(0),
    actor: ann,
    ...fields,
  });
  test("tells adding from removing by the event's name", () => {
    const added = (name: string, fields = {}) =>
      (toIssueEvent(raw(name, fields), 1) as { added?: boolean } | null)?.added;
    const withLabel = { label: { name: "a", color: "0" } };
    expect(added("LabeledEvent", withLabel)).toBe(true);
    expect(added("UnlabeledEvent", withLabel)).toBe(false);
    expect(added("DemilestonedEvent", { milestoneTitle: "v1" })).toBe(false);
    expect(added("IssueCommentUnpinnedEvent")).toBe(false);
    expect(added("PinnedEvent")).toBe(true);
    expect(added("RemovedFromProjectV2Event", { project: { title: "P" } })).toBe(false);
  });
  test("says which commit closed it", () => {
    const closer = { __typename: "Commit", abbreviatedOid: "abc1234", url: "u" };
    expect(toIssueEvent(raw("ClosedEvent", { stateReason: "COMPLETED", closer }), 1)).toMatchObject(
      {
        reason: "COMPLETED",
        commit: { sha: "abc1234" },
        by: null,
      },
    );
  });
  test("leaves out what the viewer can't see", () => {
    expect(toIssueEvent(raw("CrossReferencedEvent", { source: null }), 1)).toBeNull();
    expect(toIssueEvent(raw("SomethingNewEvent"), 1)).toBeNull();
  });
  test("filter names match GitHub's", () => {
    expect(itemTypeName("SubIssueAddedEvent")).toBe("SUB_ISSUE_ADDED_EVENT");
    expect(itemTypeName("AddedToProjectV2Event")).toBe("ADDED_TO_PROJECT_V2_EVENT");
  });
});

describe("relations", () => {
  const meta = {
    parent: null,
    subIssues: [item("a", { state: "CLOSED" })],
    // More exist than were loaded.
    subIssuesTotal: 60,
    subIssuesDone: 10,
    blockedBy: [],
    blocking: [],
  } as unknown as IssueMeta;

  test("progress follows sub-issues in and out", () => {
    const more = applyRelation(meta, "sub-issue", item("b"), true);
    expect(more).toMatchObject({ subIssuesTotal: 61, subIssuesDone: 10 });
    expect(applyRelation(more, "sub-issue", item("a", { state: "CLOSED" }), false)).toMatchObject({
      subIssuesTotal: 60,
      subIssuesDone: 9,
    });
  });
  test("adding the same one twice counts once", () => {
    const again = applyRelation(meta, "sub-issue", item("a", { state: "CLOSED" }), true);
    expect(again.subIssues).toHaveLength(1);
    expect(again.subIssuesTotal).toBe(60);
  });
  test("reads every way to name an issue", () => {
    const ref = (text: string) => parseIssueReference(text, "o", "r");
    expect(ref(" #12 ")).toEqual({ owner: "o", repo: "r", number: 12 });
    expect(ref("a/b.c#3")).toEqual({ owner: "a", repo: "b.c", number: 3 });
    expect(ref("https://github.com/a/b/issues/3#issuecomment-1")).toEqual({
      owner: "a",
      repo: "b",
      number: 3,
    });
    expect(ref("https://github.com/a/b/pull/3")).toBeNull();
    expect(ref("fix 3")).toBeNull();
  });
  test("names the repository only when it is another one", () => {
    expect(relatedLabel(item("a"), "O", "R")).toBe("#1");
    expect(relatedLabel(item("a", { repository: "x/y" }), "o", "r")).toBe("x/y#1");
  });
});

test("a quote leaves out hidden notes and keeps blank lines quoted", () => {
  expect(quoted("<!-- bot -->\nOne\n\nTwo\n")).toBe("> One\n>\n> Two\n\n");
});
