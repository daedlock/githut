import { expect, test } from "bun:test";
import { lockedWorkflow, parseScopes } from "./useTokenScopes";

const CI = ".github/workflows/ci.yml";

test("a workflow file is locked only when the scopes are known to leave it out", () => {
  expect(lockedWorkflow(["a", CI], parseScopes("repo, read:org"))).toBe(CI);
  expect(lockedWorkflow([CI], parseScopes(""))).toBe(CI);
  expect(lockedWorkflow([CI], parseScopes("repo, workflow"))).toBeUndefined();
  expect(lockedWorkflow([CI], parseScopes(undefined))).toBeUndefined();
  expect(lockedWorkflow([CI], undefined)).toBeUndefined();
});

test("other files are never locked", () => {
  expect(lockedWorkflow([".github/dependabot.yml", "workflows/ci.yml"], ["repo"])).toBeUndefined();
});
