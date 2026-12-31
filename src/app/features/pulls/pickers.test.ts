import { expect, test } from "bun:test";
import { restoreHeadBranch } from "./hooks";
import { editLabels, setLabels } from "./pickers";

type Client = NonNullable<Parameters<typeof setLabels>[4]>;

function fakeClient(fail?: Error) {
  const calls: [string, unknown][] = [];
  const request = async (route: string, params: unknown) => {
    calls.push([route, params]);
    if (fail) throw fail;
    return { data: {} };
  };
  return { calls, client: { request } as unknown as Client };
}

const target = { owner: "o", repo: "r", issue_number: 1 };

test("labels are added and removed by name, never sent as a whole list", async () => {
  const { calls, client } = fakeClient();
  await setLabels("o", "r", 1, { add: ["bug"], remove: ["old"] }, client);
  expect(calls).toEqual([
    ["POST /repos/{owner}/{repo}/issues/{issue_number}/labels", { ...target, labels: ["bug"] }],
    [
      "DELETE /repos/{owner}/{repo}/issues/{issue_number}/labels/{name}",
      { ...target, name: "old" },
    ],
  ]);
});

test("removing a label that's already gone is fine, any other failure isn't", async () => {
  const failure = (message: string) =>
    Object.assign(new Error(message), { status: 404, response: { data: { message } } });
  const remove = (message: string) =>
    setLabels("o", "r", 1, { add: [], remove: ["old"] }, fakeClient(failure(message)).client);
  await remove("Label does not exist");
  await expect(remove("Not Found")).rejects.toThrow("Not Found");
});

test("an edit keeps the other labels", () => {
  const label = (id: number, name: string) => ({ id, name, color: "ff0000", description: null });
  const a = label(1, "a");
  const c = label(3, "c");
  expect(editLabels([a, label(2, "b")], { add: ["c", "a"], remove: ["b"] }, [c])).toEqual([a, c]);
  const unknown = editLabels([a], { add: ["x", "y"], remove: [] });
  expect(new Set(unknown.map((l) => l.id)).size).toBe(3);
});

test("restoring a branch recreates it in the head repository at the last commit", async () => {
  const { calls, client } = fakeClient();
  const head = { ref: "fix/a", sha: "abc", repo: { full_name: "fork/r" } };
  type Pr = Parameters<typeof restoreHeadBranch>[1];
  await restoreHeadBranch(client, { head } as unknown as Pr);
  expect(calls).toEqual([
    [
      "POST /repos/{owner}/{repo}/git/refs",
      { owner: "fork", repo: "r", ref: "refs/heads/fix/a", sha: "abc" },
    ],
  ]);
  const gone = restoreHeadBranch(client, { head: { ...head, repo: null } } as unknown as Pr);
  await expect(gone).rejects.toThrow("deleted");
  expect(calls).toHaveLength(1);
});
