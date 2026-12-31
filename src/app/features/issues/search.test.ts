import { describe, expect, test } from "bun:test";
import type { ActiveFilter } from "@/app/components/ui/filter-bar";
import { ME, matchesPills, NONE, pillQualifiers } from "./filters";
import {
  activeToSearch,
  belongsInList,
  buildIssueQuery,
  compareIssues,
  issueSearchSchema,
  parseTyped,
  resolveListFilters,
  searchToActive,
} from "./search";
import { testIssue } from "./testIssue";

const resolve = (search: object) => resolveListFilters(issueSearchSchema.parse(search));
const is = (fieldId: string, value: string): ActiveFilter => ({ fieldId, op: "is", value });
const not = (fieldId: string, value: string): ActiveFilter => ({ fieldId, op: "is_not", value });

describe("the list's URL", () => {
  test("filters survive a round trip", () => {
    const active = [
      is("label", "bug"),
      is("label", "ui"),
      not("author", "bot"),
      is("milestone", NONE),
    ];
    const parsed = issueSearchSchema.parse(JSON.parse(JSON.stringify(activeToSearch(active))));
    expect(searchToActive(parsed)).toEqual(expect.arrayContaining(active));
    expect(searchToActive(parsed)).toHaveLength(active.length);
  });
  test("reads single values and numbers, and ignores nonsense", () => {
    const parsed = issueSearchSchema.parse({ q: 464, label: "bug", milestone: 2, sort: "best" });
    expect(parsed).toMatchObject({ q: "464", label: ["bug"], milestone: ["2"] });
    expect(parsed.sort).toBeUndefined();
  });
  test("removing the last filter clears its parameter", () => {
    const patch = activeToSearch([]);
    expect("label" in patch).toBe(true);
    expect(patch.label).toBeUndefined();
  });
});

describe("parseTyped", () => {
  test("a number names an issue", () => {
    expect(parseTyped("#464")).toMatchObject({ number: 464, terms: "464" });
    expect(parseTyped("464").number).toBe(464);
    expect(parseTyped("464 crash").number).toBeNull();
  });
  test("a typed state wins over the tab", () => {
    expect(resolve({ q: "is:closed crash", state: "open" })).toMatchObject({
      state: "closed",
      typed: { words: "crash", terms: "crash", qualified: false },
    });
    expect(parseTyped("-is:open").state).toBe("closed");
  });
  test("keeps quoted qualifiers whole", () => {
    expect(parseTyped('label:"good first issue" crash')).toMatchObject({
      words: "crash",
      terms: 'label:"good first issue" crash',
      qualified: true,
    });
  });
});

describe("the query", () => {
  test("joins everything into one search", () => {
    const list = resolve({ q: "crash", label: ["bug"], assignee: [NONE] });
    expect(buildIssueQuery("o/r", list, "closed")).toBe(
      'repo:o/r is:issue is:closed label:"bug" no:assignee crash',
    );
  });
  test("several authors mean any of them", () => {
    expect(pillQualifiers([is("author", "ann"), is("author", "dependabot[bot]")])).toEqual([
      '(author:"ann" OR author:"app/dependabot")',
    ]);
  });
  test("'has some' uses the spelling GitHub doesn't ignore", () => {
    expect(pillQualifiers([not("label", NONE)])).toEqual(["has:label"]);
  });
  test("a value can't escape its quotes", () => {
    expect(pillQualifiers([is("label", 'x" is:closed')])).toEqual(['label:"x is:closed"']);
  });
  test("@me stays unquoted", () => {
    expect(pillQualifiers([is("assignee", ME)])).toEqual(["assignee:@me"]);
  });
});

describe("matching on this device", () => {
  const issue = testIssue(1, { labels: [{ name: "Bug" }] as never });
  test("follows the same rules as the query", () => {
    expect(matchesPills(issue, [is("label", "bug")])).toBe(true);
    expect(matchesPills(issue, [is("label", "bug"), is("label", "ui")])).toBe(false);
    expect(matchesPills(issue, [is("author", "bob"), is("author", "ann")])).toBe(true);
    expect(matchesPills(issue, [is("assignee", NONE)])).toBe(true);
    expect(matchesPills(issue, [is("label", NONE)])).toBe(false);
    expect(matchesPills(issue, [not("author", ME)], "Ann")).toBe(false);
  });
  test("leaves qualifiers it can't judge to GitHub", () => {
    expect(belongsInList(issue, resolve({ q: "comments:>3" }))).toBe(false);
    expect(belongsInList(issue, resolve({}))).toBe(true);
    expect(belongsInList(issue, resolve({ q: "nowhere" }))).toBe(false);
  });
});

test("ties in a sort fall back to the newest first", () => {
  const rows = [testIssue(1, { comments: 2 }), testIssue(2), testIssue(3, { comments: 2 })];
  expect(rows.sort(compareIssues("comments")).map((i) => i.number)).toEqual([3, 1, 2]);
  expect(rows.sort(compareIssues("oldest")).map((i) => i.number)).toEqual([1, 2, 3]);
});
