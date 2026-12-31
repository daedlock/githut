import { expect, test } from "bun:test";
import { prefillPr } from "@/app/features/pulls/lib/prPrefill";

test("one commit gives its subject and message, above the template", () => {
  expect(
    prefillPr({ messages: ["Fix it\n\nBecause.\n"], branch: "fix-it", template: "## Checks" }),
  ).toEqual({ title: "Fix it", body: "Because.\n\n## Checks" });
});

test("several commits give the branch name", () => {
  expect(prefillPr({ messages: ["a", "b"], branch: "fix/slow_first-load", template: "" })).toEqual({
    title: "Fix/slow first load",
    body: "",
  });
});
