import { expect, test } from "bun:test";
import { describeError } from "./errors";

const failure = (status: number, data: unknown = {}, headers = {}) =>
  Object.assign(new Error("HttpError"), { status, response: { data, headers } });

test("a rejected write keeps GitHub's reason", () => {
  expect(
    describeError(
      failure(422, {
        message: "Validation Failed",
        errors: [{ message: "A pull request already exists for a:b." }],
      }),
    ),
  ).toBe("A pull request already exists for a:b.");
});

test("access problems say what to do", () => {
  expect(describeError(failure(403, {}, { "x-github-sso": "required; url=x" }))).toContain(
    "single sign-on",
  );
  expect(describeError(failure(403, { message: "API rate limit exceeded" }))).toContain(
    "rate limit",
  );
  expect(describeError(failure(404))).toContain("can't find");
  expect(describeError(new TypeError("Failed to fetch"))).toContain("connection");
});
