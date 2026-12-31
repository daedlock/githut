import { expect, test } from "bun:test";
import { buildRowMetaQuery, toCheckContexts, toRowMeta } from "@/app/features/pulls/listMeta";

type Raw = Parameters<typeof toRowMeta>[0];
const raw = (patch: Partial<Raw> = {}): Raw => ({
  headRefName: "topic",
  baseRefName: "main",
  state: "OPEN",
  mergeable: "MERGEABLE",
  reviewDecision: null,
  latestOpinionatedReviews: { nodes: [] },
  commits: { nodes: [] },
  ...patch,
});

test("one query covers every row", () => {
  const query = buildRowMetaQuery([7, 12]);
  expect(query).toContain("p7: pullRequest(number: 7)");
  expect(query).toContain("p12: pullRequest(number: 12)");
});

test("counts check runs and commit statuses together", () => {
  const { checks } = toRowMeta(
    raw({
      commits: {
        nodes: [
          {
            commit: {
              statusCheckRollup: {
                contexts: {
                  checkRunCountsByState: [
                    { state: "SUCCESS", count: 3 },
                    { state: "SKIPPED", count: 2 },
                  ],
                  statusContextCountsByState: [{ state: "ERROR", count: 1 }],
                },
              },
            },
          },
        ],
      },
    }),
  );
  expect(checks).toMatchObject({ passing: 3, skipped: 2, failing: 1, total: 6 });
});

test("without required reviews the reviews themselves decide", () => {
  const nodes = [{ state: "CHANGES_REQUESTED", author: { login: "bob" } }, null];
  expect(toRowMeta(raw({ latestOpinionatedReviews: { nodes } })).reviewDecision).toBe(
    "changes_requested",
  );
});

test("only an open pull request can conflict", () => {
  expect(toRowMeta(raw({ mergeable: "CONFLICTING" })).conflicting).toBe(true);
  expect(toRowMeta(raw({ mergeable: "CONFLICTING", state: "CLOSED" })).conflicting).toBe(false);
  expect(toRowMeta(raw({ mergeable: "UNKNOWN", state: "MERGED" })).mergeabilityUnknown).toBe(false);
});

test("lists failing checks first", () => {
  const run = (name: string, conclusion: string) => ({
    __typename: "CheckRun" as const,
    name,
    status: "COMPLETED",
    conclusion,
    detailsUrl: null,
    checkSuite: null,
  });
  const status = {
    __typename: "StatusContext" as const,
    context: "deploy",
    state: "PENDING",
    description: null,
    targetUrl: null,
  };
  const names = toCheckContexts([run("ok", "SUCCESS"), null, status, run("bad", "FAILURE")]);
  expect(names.map((c) => c.name)).toEqual(["bad", "deploy", "ok"]);
});
