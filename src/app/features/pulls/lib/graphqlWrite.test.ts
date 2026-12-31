import { expect, test } from "bun:test";
import { unwrapGraphqlError } from "@/app/features/pulls/lib/graphqlWrite";

test("keeps GitHub's own messages", () => {
  const error = { errors: [{ message: "Head branch was modified" }, { message: "Try again" }] };
  expect((unwrapGraphqlError(error) as Error).message).toBe("Head branch was modified. Try again");
});

test("anything else passes through untouched", () => {
  const error = new TypeError("fetch failed");
  expect(unwrapGraphqlError(error)).toBe(error);
  expect(unwrapGraphqlError(null)).toBeNull();
});
