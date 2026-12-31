import { describe, expect, test } from "bun:test";
import {
  addClosingReference,
  closingReferences,
  removeClosingReference,
} from "@/app/features/pulls/lib/closingKeywords";

const REPO = "acme/web";
const issue = (number: number, repository = REPO) => ({ repository, number });

describe("closingReferences", () => {
  test("reads every form GitHub accepts, once each", () => {
    const body =
      "Closes #1, fixes: #2 and RESOLVED acme/api#3.\nfix https://github.com/acme/api/issues/4\ncloses #1";
    expect(closingReferences(body, REPO)).toEqual([
      issue(1),
      issue(2),
      issue(3, "acme/api"),
      issue(4, "acme/api"),
    ]);
  });

  test("ignores plain mentions and code", () => {
    expect(closingReferences("See #1. `closes #2`\n```\nfixes #3\n```", REPO)).toEqual([]);
  });
});

describe("addClosingReference", () => {
  test("starts a paragraph, then lists the next ones under it", () => {
    const one = addClosingReference("Why.", issue(1), REPO);
    expect(one).toBe("Why.\n\nCloses #1");
    expect(addClosingReference(one, issue(2, "acme/api"), REPO)).toBe(
      "Why.\n\nCloses #1\nCloses acme/api#2",
    );
  });

  test("leaves a body that already closes the issue alone", () => {
    expect(addClosingReference("Fixes #1", issue(1), REPO)).toBe("Fixes #1");
    expect(addClosingReference("", issue(1), REPO)).toBe("Closes #1");
  });
});

describe("removeClosingReference", () => {
  test("drops the whole line when nothing else is on it", () => {
    expect(removeClosingReference("Why.\n\nCloses #1\nCloses #2", issue(1), REPO)).toBe(
      "Why.\n\nCloses #2",
    );
  });

  test("keeps the rest of a shared line", () => {
    expect(removeClosingReference("Closes #1, closes #2", issue(1), REPO)).toBe("closes #2");
  });

  test("leaves the text alone when the issue isn't in it", () => {
    expect(removeClosingReference("See #1 \n", issue(1), REPO)).toBe("See #1 \n");
  });
});
