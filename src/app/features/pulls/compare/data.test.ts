import { expect, test } from "bun:test";
import { createPullBody, type NewPull } from "@/app/features/pulls/compare/data";

const pull = (head: NewPull["head"]) =>
  createPullBody("acme", {
    title: " Fix ",
    body: "",
    base: "main",
    head,
    draft: true,
    maintainerCanModify: true,
  } as NewPull);

test("a branch of the repository goes by its name", () => {
  expect(pull({ ref: "topic" })).toEqual({
    title: "Fix",
    body: "",
    base: "main",
    head: "topic",
    draft: true,
  });
});

test("a fork's branch goes with its owner, and may let maintainers push", () => {
  expect(pull({ owner: "bob", repo: "fork", ref: "topic" })).toMatchObject({
    head: "bob:topic",
    maintainer_can_modify: true,
  });
});

test("a fork under the same owner is named", () => {
  expect(pull({ owner: "Acme", repo: "fork", ref: "topic" })).toMatchObject({
    head: "topic",
    head_repo: "fork",
  });
});
