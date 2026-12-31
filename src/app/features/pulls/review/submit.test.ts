import { expect, test } from "bun:test";
import type { PendingComment } from "@/app/features/pulls/stores/review";
import { submitReview } from "./submit";

const target = { owner: "o", repo: "r", number: 7 };
const line: PendingComment = { id: -1, path: "a.ts", side: "RIGHT", line: 4, body: "Here" };
const range: PendingComment = { ...line, id: -2, startLine: 2, body: "These" };
const file: PendingComment = { ...line, id: -3, line: 0, subjectType: "file", body: "All" };
const vars = { event: "COMMENT", body: " Hi ", pullRequestId: "PR", commitId: "sha" } as const;

function fakeClient(failOn?: string) {
  const calls: { op: string; input: Record<string, unknown> }[] = [];
  const run = (op: string, input: Record<string, unknown>) => {
    calls.push({ op, input });
    return op === failOn
      ? Promise.reject(new Error(`${op} failed`))
      : Promise.resolve({ addPullRequestReview: { pullRequestReview: { id: "REV" } } });
  };
  const client = {
    request: (route: string, input: Record<string, unknown>) => run(route.split(" ")[0]!, input),
    graphql: (query: string, v: { input: Record<string, unknown> }) =>
      run(/\{\s*(\w+)\(input/.exec(query)![1]!, v.input),
  };
  return { client: client as unknown as Parameters<typeof submitReview>[0], calls };
}

test("line comments go in one request, on the head they were placed against", async () => {
  const { client, calls } = fakeClient();
  await submitReview(client, target, { ...vars, pending: [line, range] });
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({
    op: "POST",
    input: {
      commit_id: "sha",
      event: "COMMENT",
      body: "Hi",
      comments: [
        { path: "a.ts", line: 4, side: "RIGHT", body: "Here" },
        { path: "a.ts", start_line: 2, line: 4, start_side: "RIGHT", body: "These" },
      ],
    },
  });
});

test("a file comment builds the review as a draft, then submits it", async () => {
  const { client, calls } = fakeClient();
  await submitReview(client, target, { ...vars, pending: [line, file] });
  expect(calls.map((c) => c.op)).toEqual([
    "addPullRequestReview",
    "addPullRequestReviewThread",
    "submitPullRequestReview",
  ]);
  expect(calls[1]!.input).toMatchObject({ path: "a.ts", subjectType: "FILE", body: "All" });
});

test("a failed step discards the draft and reports the first failure", async () => {
  const { client, calls } = fakeClient("submitPullRequestReview");
  await expect(submitReview(client, target, { ...vars, pending: [file] })).rejects.toThrow(
    "submitPullRequestReview failed",
  );
  expect(calls.at(-1)).toEqual({
    op: "deletePullRequestReview",
    input: { pullRequestReviewId: "REV" },
  });
});
