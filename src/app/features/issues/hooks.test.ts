import { expect, test } from "bun:test";
import { placeCreatedComment } from "./hooks";
import type { RepoIssueComment } from "./schemas";

const comment = (id: number, body = `c${id}`) => ({ id, body }) as RepoIssueComment;
const created = comment(7);
const ids = (list: RepoIssueComment[]) => placeCreatedComment(list, -1, created).map((c) => c.id);

test("a posted comment shows once, whatever a poll did to its temporary row", () => {
  expect(ids([comment(1), comment(-1), comment(-2)])).toEqual([1, 7, -2]);
  expect(ids([comment(1)])).toEqual([1, 7]);
  expect(ids([comment(1), comment(7)])).toEqual([1, 7]);
  expect(ids([comment(7), comment(-1)])).toEqual([7]);
});
