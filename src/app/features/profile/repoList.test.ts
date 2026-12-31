import { expect, test } from "bun:test";
import type { ProfileRepo } from "./hooks";
import { listRepos } from "./repoList";

const repo = (name: string, extra: Partial<ProfileRepo> = {}) =>
  ({
    name,
    description: null,
    language: null,
    stars: 0,
    pushedAt: "2026-01-01T00:00:00Z",
    visibility: "public",
    fork: false,
    archived: false,
    ...extra,
  }) as ProfileRepo;

const repos = [
  repo("beta", { stars: 5, language: "Rust", fork: true }),
  repo("alpha", { description: "a parser", pushedAt: "2026-02-01T00:00:00Z" }),
  repo("gamma", { visibility: "private", archived: true }),
];
const names = (options: Partial<Parameters<typeof listRepos>[1]>) =>
  listRepos(repos, { query: "", kind: "all", sort: "name", ...options }).map((r) => r.name);

test("filters by words in the name, description or language", () => {
  expect(names({ query: "rust" })).toEqual(["beta"]);
  expect(names({ query: "alpha PARSER" })).toEqual(["alpha"]);
  expect(names({ query: "alpha rust" })).toEqual([]);
});

test("filters by kind and sorts", () => {
  expect(names({ kind: "sources" })).toEqual(["alpha", "gamma"]);
  expect(names({ kind: "private" })).toEqual(["gamma"]);
  expect(names({ sort: "stars" })[0]).toBe("beta");
  expect(names({ sort: "recent" })[0]).toBe("alpha");
});
