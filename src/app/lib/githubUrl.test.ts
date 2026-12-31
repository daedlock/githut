import { describe, expect, test } from "bun:test";
import { refPageHref, splitKnownRef, toInternalHref } from "./githubUrl";
import { getOpenInGithubHref, githubHrefFor } from "./openGithubUrl";

const SHA = "0123456789abcdef0123456789abcdef01234567";

describe("toInternalHref", () => {
  const cases: [string, string | null][] = [
    // Repositories
    ["/octo/app", "/octo/app"],
    ["/octo/app.git", "/octo/app"],
    ["/octo/app#readme", "/octo/app#readme"],
    ["/octo", "/octo"],
    ["/octo?tab=repositories", "/octo"],
    ["/octo?tab=stars", null],
    // Files: certain refs open directly, others are looked up first
    [
      "/octo/app/blob/main/src/a.ts#L10-L20",
      "/octo/app/code?path=src%2Fa.ts&branch=main&view=blob#L10-L20",
    ],
    [`/octo/app/blob/${SHA}/a.ts`, `/octo/app/code?path=a.ts&branch=${SHA}&view=blob`],
    ["/octo/app/blob/HEAD/a%20b.md", "/octo/app/code?path=a+b.md&view=blob"],
    ["/octo/app/tree/main/src", "/octo/app/code?path=src&branch=main&view=tree"],
    ["/octo/app/tree/dev", "/octo/app/code?branch=dev"],
    ["/octo/app/tree/123", "/octo/app/code?branch=%22123%22"],
    ["/octo/app/blob/feat/x/src/a.ts#L3", "/octo/app/blob/feat/x/src/a.ts#L3"],
    ["/octo/app/tree/feat/x", "/octo/app/tree/feat/x"],
    ["/octo/app/blame/main/a.ts", "/octo/app/code?path=a.ts&branch=main&view=blob&mode=blame"],
    ["/octo/app/raw/main/a.ts", null],
    // Commits
    ["/octo/app/commits", "/octo/app/commits"],
    ["/octo/app/commits/dev", "/octo/app/commits?branch=dev"],
    ["/octo/app/commits/main/a.ts", "/octo/app/code?path=a.ts&branch=main&view=blob&mode=history"],
    ["/octo/app/commits/feat/x", "/octo/app/commits/feat/x"],
    ["/octo/app/commit/abc1234", "/octo/app/commit/abc1234"],
    ["/octo/app/compare/main...feat/x", "/octo/app/compare/main...feat/x"],
    // Pull requests and issues
    ["/octo/app/pull/7", "/octo/app/pull/7"],
    ["/octo/app/pull/7#issuecomment-12", "/octo/app/pull/7#issuecomment-12"],
    ["/octo/app/pull/7#pullrequestreview-9", "/octo/app/pull/7#pullrequestreview-9"],
    ["/octo/app/pull/7/files", "/octo/app/pr/7"],
    ["/octo/app/pull/7/files#discussion_r5", "/octo/app/pr/7#discussion_r5"],
    ["/octo/app/pull/7/changes", "/octo/app/pr/7"],
    ["/octo/app/pull/7/commits", "/octo/app/pull/7/commits"],
    [`/octo/app/pull/7/commits/${SHA}`, `/octo/app/commit/${SHA}`],
    ["/octo/app/pull/7/checks?check_run_id=1", "/octo/app/pull/7/checks"],
    ["/octo/app/issues/3#issuecomment-4", "/octo/app/issues/3#issuecomment-4"],
    ["/octo/app/issues", "/octo/app/issues"],
    ["/octo/app/issues?q=is%3Aissue+is%3Aopen", "/octo/app/issues"],
    [
      "/octo/app/issues?q=is%3Aissue+label%3Abug",
      "/search?type=issues&q=repo%3Aocto%2Fapp+label%3Abug",
    ],
    [
      "/octo/app/pulls?q=is%3Apr+author%3Aada+state%3Aclosed",
      "/search?type=pulls&q=repo%3Aocto%2Fapp+author%3Aada+is%3Aclosed",
    ],
    [
      "/octo/app/labels/good%20first%20issue",
      "/search?type=issues&q=repo%3Aocto%2Fapp+label%3A%22good+first+issue%22+is%3Aopen",
    ],
    // Actions
    ["/octo/app/actions", "/octo/app/actions"],
    ["/octo/app/actions/runs/55", "/octo/app/actions/runs/55"],
    ["/octo/app/actions/runs/55/job/66", "/octo/app/actions/runs/55?job=66"],
    ["/octo/app/actions/runs/55/attempts/2", "/octo/app/actions/runs/55?attempt=2"],
    ["/octo/app/actions/workflows/ci.yml", null],
    // Releases
    ["/octo/app/releases", "/octo/app/releases"],
    ["/octo/app/releases/tag/v1.0", "/octo/app/releases/tag/v1.0"],
    ["/octo/app/releases/tag/pkg/v1", "/octo/app/releases/tag/pkg%2Fv1"],
    ["/octo/app/releases/download/v1/x.zip", null],
    ["/octo/app/tags", "/octo/app/tags"],
    ["/octo/app/branches", "/octo/app/branches"],
    // Projects, organizations, account pages
    ["/octo/app/projects", "/octo/app/projects"],
    ["/orgs/octo/projects/7", "/projects/orgs/octo/7"],
    ["/users/ada/projects/7/views/2", "/projects/users/ada/7?view=2"],
    ["/orgs/octo", "/octo"],
    ["/orgs/octo/repositories", "/octo"],
    ["/orgs/octo/people", "/octo"],
    ["/orgs/octo/teams/core", null],
    ["/notifications", "/"],
    ["/pulls", "/?view=work"],
    ["/issues", "/?view=work"],
    ["/topics/react", "/search?type=repositories&q=topic%3Areact"],
    ["/search?q=router&type=code", "/search?type=code&q=router"],
    ["/search?q=is%3Apr+router&type=issues", "/search?type=pulls&q=router"],
    ["/search?q=x&type=discussions", null],
    // Pages GitHut doesn't have open on GitHub
    ["/octo/app/issues/new", "/octo/app/issues/new"],
    [
      "/octo/app/issues/new?title=A%20bug&labels=a,b",
      "/octo/app/issues/new?title=A+bug&labels=a%2Cb",
    ],
    ["/octo/app/releases/new?tag=v2", "/octo/app/releases/new?tag=v2"],
    ["/octo/app/releases/new?tag=v2&body=x", null],
    ["/octo/app/releases/edit/v1", "/octo/app/releases/edit/v1"],
    ["/new", "/new"],
    ["/new?template_owner=octo&template_name=kit", "/new?template=octo%2Fkit"],
    ["/octo/app/wiki", null],
    ["/octo/app/settings", null],
    ["/octo/app/discussions/4", null],
    ["/octo/app/security/advisories", null],
    ["/octo/app/milestone/2", null],
    ["/marketplace", null],
    ["/settings/profile", null],
  ];
  for (const [path, expected] of cases)
    test(path, () => expect(toInternalHref(`https://github.com${path}`)).toBe(expected));

  test("only github.com", () => {
    expect(toInternalHref("https://evil.example/octo/app")).toBeNull();
    expect(toInternalHref("https://gist.github.com/octo/1")).toBeNull();
    expect(toInternalHref("https://github.com.evil.example/octo/app")).toBeNull();
    expect(toInternalHref("/octo/app")).toBeNull();
    expect(toInternalHref("https://github.com/%E0%A4%A")).toBeNull();
  });
});

test("the longest known ref wins", () => {
  const tail = ["feat", "x", "src", "a.ts"];
  expect(splitKnownRef(tail, ["feat", "feat/x"])).toEqual({ ref: "feat/x", path: "src/a.ts" });
  expect(splitKnownRef(tail, ["feat/x/src/a.ts"])).toEqual({ ref: "feat/x/src/a.ts", path: "" });
  expect(splitKnownRef(tail, ["main"])).toBeNull();
  expect(refPageHref("o/r", "commits", { ref: "feat/x", path: "" })).toBe(
    "/o/r/commits?branch=feat%2Fx",
  );
});

describe("githubHrefFor", () => {
  const cases: [string, string | null][] = [
    ["/", "https://github.com/notifications"],
    [
      "/octo/app/code?path=src%2Fa.ts&view=blob&branch=feat%2Fx#L10-L20",
      "https://github.com/octo/app/blob/feat/x/src/a.ts#L10-L20",
    ],
    ["/octo/app/code?branch=%22123%22", "https://github.com/octo/app/tree/123"],
    [
      "/octo/app/code?path=a.ts&view=blob&mode=blame",
      "https://github.com/octo/app/blame/HEAD/a.ts",
    ],
    ["/octo/app/commit/abc1234", "https://github.com/octo/app/commit/abc1234"],
    ["/octo/app/pr/7", "https://github.com/octo/app/pull/7/files"],
    ["/octo/app/pull/7#issuecomment-1", "https://github.com/octo/app/pull/7#issuecomment-1"],
    ["/octo/app/actions/runs/5?job=6", "https://github.com/octo/app/actions/runs/5/job/6"],
    ["/octo/app/releases/tag/v1", "https://github.com/octo/app/releases/tag/v1"],
    ["/octo/app/compare/main...dev", "https://github.com/octo/app/compare/main...dev"],
    ["/search?type=pulls&q=router", "https://github.com/search?q=router&type=pullrequests"],
    ["/projects/orgs/octo/7?view=2", "https://github.com/orgs/octo/projects/7/views/2"],
    [
      "/octo/app/edit?path=src%2Fa.ts&branch=main",
      "https://github.com/octo/app/edit/main/src/a.ts",
    ],
    ["/octo/app/edit?action=upload&branch=main", "https://github.com/octo/app/upload/main"],
    ["/login", null],
  ];
  for (const [href, expected] of cases)
    test(href, () => expect(githubHrefFor(href)).toBe(expected));

  test("a file link round-trips", () => {
    const github = "https://github.com/octo/app/blob/main/src/a.ts#L3";
    expect(githubHrefFor(toInternalHref(github)!)).toBe(github);
    expect(getOpenInGithubHref({ pathname: "/octo" })).toBe("https://github.com/octo");
  });
});
