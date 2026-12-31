import { describe, expect, test } from "bun:test";
import {
  activeToFilters,
  buildSearchQuery,
  filtersToActive,
  isQuickView,
  matchesPullText,
  normalizeQuery,
  type PullsFilters,
  queryNumber,
  searchToFilters,
} from "./search";

const query = (f: PullsFilters) => buildSearchQuery("acme", "app", f, { advanced: true });
const BASE = "repo:acme/app is:pr";

describe("buildSearchQuery", () => {
  test("closed leaves merged pull requests out", () => {
    expect(query({})).toBe(`${BASE} is:open`);
    expect(query({ state: "merged" })).toBe(`${BASE} is:merged`);
    expect(query({ state: "closed" })).toBe(`${BASE} is:closed is:unmerged`);
    expect(query({ state: "all" })).toBe(BASE);
  });

  test("a reviewer is someone asked or someone who reviewed", () => {
    expect(query({ reviewer: ["ann"] })).toBe(
      `${BASE} is:open (review-requested:ann OR reviewed-by:ann)`,
    );
    // The basic search syntax has no OR.
    expect(buildSearchQuery("acme", "app", { reviewer: ["ann"] })).toBe(
      `${BASE} is:open reviewed-by:ann`,
    );
  });

  test("two authors are either, two labels are both", () => {
    expect(query({ author: ["ann", "bob"], label: ["bug", "help wanted"] })).toBe(
      `${BASE} is:open (author:ann OR author:bob) label:"bug" label:"help wanted"`,
    );
  });

  test("review, checks, base and draft", () => {
    expect(
      query({ review: "approved", checks: "failure", base: ["release/1.0"], draft: "false" }),
    ).toBe(`${BASE} is:open draft:false review:approved status:failure base:release/1.0`);
  });

  test("typed text and qualifiers pass through", () => {
    expect(query({ q: "  crash   author:ann " })).toBe(`${BASE} is:open crash author:ann`);
  });

  test("a typed state replaces the tab's", () => {
    expect(query({ q: "is:merged crash" })).toBe(`${BASE} is:merged crash`);
    expect(query({ q: "-is:closed" })).toBe(`${BASE} -is:closed`);
    expect(query({ q: "this:open" })).toBe(`${BASE} is:open this:open`);
  });
});

test("a number is looked up with or without its hash", () => {
  expect(normalizeQuery("#123")).toBe("123");
  expect(queryNumber("#123")).toBe(123);
  expect(queryNumber("123")).toBe(123);
  expect(queryNumber("fix 123")).toBeNull();
  expect(queryNumber("")).toBeNull();
});

test("the loader and the page derive the same filters", () => {
  expect(searchToFilters({ q: " " })).toEqual({ q: undefined, state: "open", sort: "newest" });
});

describe("filter pills", () => {
  const filters: PullsFilters = {
    draft: "true",
    checks: "failure",
    label: ["bug"],
    excludeAuthor: ["bot"],
    base: ["main"],
  };

  test("round trip", () => {
    const back = activeToFilters(filtersToActive(filters));
    expect(back).toMatchObject(filters);
  });

  test("clearing every pill clears every param", () => {
    const patch = activeToFilters([]);
    expect(Object.keys(patch)).toContain("excludeRequested");
    expect(Object.values(patch).every((v) => v === undefined)).toBe(true);
  });

  test("a quick view is on only when it is the whole filter", () => {
    expect(isQuickView({ author: ["me"], state: "merged" }, "mine", "me")).toBe(true);
    expect(isQuickView({ author: ["me"], label: ["bug"] }, "mine", "me")).toBe(false);
  });
});

test("matchesPullText", () => {
  const pr = { title: "Fix crash", user: { login: "ann" }, labels: [{ name: "bug" }] };
  expect(matchesPullText(pr, "CRASH")).toBe(true);
  expect(matchesPullText(pr, "docs")).toBe(false);
});
