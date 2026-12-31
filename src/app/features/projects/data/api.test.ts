import { expect, mock, test } from "bun:test";

const sent: { route: string; params: Record<string, unknown> }[] = [];
let respond: (route: string) => void = () => {};
const real = await import("@/app/lib/github/client");
mock.module("@/app/lib/github/client", () => ({
  ...real,
  getGitHubClient: () => ({
    request: async (route: string, params: Record<string, unknown>) => {
      sent.push({ route, params });
      respond(route);
      return { data: {} };
    },
  }),
}));
// A query string gives this file the real module even when another test mocks "./api".
const { setLabels, updateIssue } = (await import(
  // @ts-expect-error query suffix
  "./api?real"
)) as typeof import("./api");

const content = {
  type: "Issue" as const,
  number: 7,
  repository: { id: "R", name: "r", nameWithOwner: "o/r", owner: "o" },
};

test("labels are added and deleted by name, never replaced as a set", async () => {
  sent.length = 0;
  await setLabels(content, ["new"], ["old", "older"]);
  expect(sent.map((s) => s.route.split(" ")[0])).toEqual(["POST", "DELETE", "DELETE"]);
  expect(sent[0]!.params.labels).toEqual(["new"]);
  expect(sent.slice(1).map((s) => s.params.name)).toEqual(["old", "older"]);
});

test("removing a label someone already removed counts as done; other failures don't", async () => {
  const error = (message: string) =>
    Object.assign(new Error("x"), { response: { data: { message } } });
  respond = () => {
    throw error("Label does not exist");
  };
  await setLabels(content, [], ["old"]);
  respond = () => {
    throw error("Not Found");
  };
  await expect(setLabels(content, [], ["old"])).rejects.toThrow();
  respond = () => {};
});

test("pull requests never send a close reason", async () => {
  sent.length = 0;
  await updateIssue(
    { ...content, type: "PullRequest" },
    { state: "closed", state_reason: "completed" },
  );
  expect(sent[0]!.params).not.toHaveProperty("state_reason");
});
