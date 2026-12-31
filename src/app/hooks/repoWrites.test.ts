import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { blobSha, ConflictError, commitFiles, type MadeBranches } from "@/app/hooks/useCommitFiles";
import { deleteBranch } from "@/app/hooks/useRepoRefs";
import { releaseSnapshot, saveRelease } from "@/app/hooks/useRepoReleases";
import { useAuthStore } from "@/app/stores/auth";

const realFetch = globalThis.fetch;
type Body = {
  query: string;
  variables: {
    input: { expectedHeadOid: string; fileChanges: { additions: Array<{ path: string }> } };
  };
};
type Call = { key: string; body?: Body };
let calls: Call[];
let repoNumber = 0;
/** A new name each time, so no answer comes from the client's cache. */
let repo: string;

/** Answers `METHOD /path` (below the repository) or `GRAPHQL`; anything else is a 404. */
function serve(routes: Record<string, () => [number, unknown]>) {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const { pathname } = new URL(request.url);
    const text = await request.text();
    const body = text ? (JSON.parse(text) as Body) : undefined;
    const key =
      pathname === "/graphql"
        ? body?.query.startsWith("mutation")
          ? "COMMIT"
          : "BLOBS"
        : `${request.method} ${decodeURIComponent(pathname).replace(`/repos/o/${repo}`, "")}`;
    calls.push({ key, body });
    const [status, data] = routes[key]?.() ?? [404, { message: "Not Found" }];
    return new Response(status === 204 ? null : JSON.stringify(data), {
      status,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
}
const keys = () => calls.map((call) => call.key);
const ref = (sha: string): [number, unknown] => [200, { ref: "", object: { sha } }];
const committed = (): [number, unknown] => [
  200,
  { data: { createCommitOnBranch: { commit: { oid: "done" } } } },
];

beforeEach(() => {
  calls = [];
  repo = `r${repoNumber++}`;
  useAuthStore.setState({ token: "test" });
});
afterEach(() => {
  globalThis.fetch = realFetch;
  useAuthStore.setState({ token: null });
});

describe("deleteBranch", () => {
  test("deletes the commit that was shown and returns it", async () => {
    serve({
      "GET /git/ref/heads/x": () => ref("a"),
      "DELETE /git/refs/heads/x": () => [204, null],
    });
    expect(await deleteBranch("o", repo, { name: "x", sha: "a" })).toBe("a");
    expect(keys()).toEqual(["GET /git/ref/heads/x", "DELETE /git/refs/heads/x"]);
  });
  test("leaves a branch that has moved", async () => {
    serve({ "GET /git/ref/heads/x": () => ref("b") });
    await expect(deleteBranch("o", repo, { name: "x", sha: "a" })).rejects.toThrow("has changed");
    expect(keys()).toEqual(["GET /git/ref/heads/x"]);
  });
  test("a branch already gone is not an error", async () => {
    serve({});
    expect(await deleteBranch("o", repo, { name: "x", sha: "a" })).toBeNull();
    expect(keys()).toEqual(["GET /git/ref/heads/x"]);
  });
});

test("blobSha is Git's own", async () => {
  expect(await blobSha(new TextEncoder().encode("hello\n"))).toBe(
    "ce013625030ba8dba906f756967f9e9ca394464a",
  );
});

describe("committing to a new branch", () => {
  const input = { branch: "main", newBranch: "x", headline: "h" };
  test("an existing branch at the same commit is refused", async () => {
    serve({
      "GET /git/ref/heads/main": () => ref("a"),
      "GET /git/ref/heads/x": () => ref("a"),
      "POST /git/refs": () => [422, { message: "Reference already exists" }],
      COMMIT: committed,
    });
    await expect(commitFiles("o", repo, input)).rejects.toThrow("already exists");
    expect(keys()).not.toContain("COMMIT");
  });
  test("one this dialog made is used again", async () => {
    let fail = true;
    let exists = false;
    serve({
      "GET /git/ref/heads/main": () => ref("a"),
      "GET /git/ref/heads/x": () => (exists ? ref("a") : [404, {}]),
      "POST /git/refs": () => {
        exists = true;
        return [201, { ref: "", object: { sha: "a" } }];
      },
      COMMIT: () => (fail ? [200, { data: null, errors: [{ message: "no" }] }] : committed()),
    });
    const made: MadeBranches = new Map();
    await expect(commitFiles("o", repo, input, made)).rejects.toThrow();
    fail = false;
    expect(await commitFiles("o", repo, input, made)).toEqual({ branch: "x", oid: "done" });
    expect(keys().filter((key) => key === "POST /git/refs")).toHaveLength(1);
  });
});

describe("the first commit to an empty repository", () => {
  const bytes = (text: string) => new TextEncoder().encode(text);
  const input = {
    branch: "main",
    headline: "h",
    empty: true,
    additions: ["a", "b", "c"].map((path) => ({ path, bytes: bytes(path) })),
    expected: { a: null, b: null, c: null },
  };
  const added = (call: Call | undefined) =>
    call?.body?.variables.input.fileChanges.additions.map((file) => file.path);

  test("one file makes the branch and the rest go in one commit", async () => {
    serve({
      "GET /git/ref/heads/main": () => [409, { message: "Git Repository is empty." }],
      "GET /branches": () => [200, []],
      "PUT /contents/a": () => [201, { commit: { sha: "first" } }],
      COMMIT: committed,
    });
    expect(await commitFiles("o", repo, input)).toEqual({ branch: "main", oid: "done" });
    expect(keys().slice(-2)).toEqual(["PUT /contents/a", "COMMIT"]);
    expect(added(calls.at(-1))).toEqual(["b", "c"]);
    expect(calls.at(-1)?.body?.variables.input.expectedHeadOid).toBe("first");
  });
  test("a retry leaves out what is already there", async () => {
    const oid = await blobSha(bytes("a"));
    serve({
      "GET /git/ref/heads/main": () => ref("first"),
      BLOBS: () => [200, { data: { repository: { f0: { oid }, f1: null, f2: null } } }],
      COMMIT: committed,
    });
    await commitFiles("o", repo, input);
    expect(added(calls.at(-1))).toEqual(["b", "c"]);
  });
  test("somebody else's file in the way is still a conflict", async () => {
    serve({
      "GET /git/ref/heads/main": () => ref("first"),
      BLOBS: () => [200, { data: { repository: { f0: { oid: "other" }, f1: null, f2: null } } }],
    });
    await expect(commitFiles("o", repo, input)).rejects.toBeInstanceOf(ConflictError);
  });
});

describe("saveRelease", () => {
  const release = (body: string) => ({
    id: 7,
    tag_name: "v1",
    target_commitish: "main",
    name: "One",
    body,
    draft: false,
    prerelease: false,
    created_at: "2026-01-01T00:00:00Z",
    published_at: "2026-01-01T00:00:00Z",
    html_url: "https://github.com/o/r/releases/tag/v1",
    author: null,
    assets: [],
  });
  const vars = {
    id: 7,
    input: { tag_name: "v1", name: "One", body: "new", draft: false, prerelease: false },
    original: releaseSnapshot(release("old") as unknown as Parameters<typeof releaseSnapshot>[0]),
  };
  test("saves over the release the edit began from", async () => {
    serve({
      "GET /releases/7": () => [200, release("old")],
      "PATCH /releases/7": () => [200, release("new")],
    });
    expect((await saveRelease("o", repo, vars)).body).toBe("new");
    expect(calls.at(-1)?.body).not.toHaveProperty("make_latest");
  });
  test("stops when somebody else changed it", async () => {
    serve({ "GET /releases/7": () => [200, release("theirs")] });
    await expect(saveRelease("o", repo, vars)).rejects.toThrow("Someone else changed");
    expect(keys()).toEqual(["GET /releases/7"]);
  });
  test("stops when it was deleted", async () => {
    serve({});
    await expect(saveRelease("o", repo, vars)).rejects.toThrow("was deleted");
  });
});
