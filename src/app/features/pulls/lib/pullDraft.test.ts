import { expect, test } from "bun:test";
import { patchDraft, readDraft } from "./pullDraft";

test("undoing a template leaves what was typed since", () => {
  let stored = patchDraft("", { body: "Mine" });
  const { body } = readDraft(stored);
  stored = patchDraft(stored, { body: "Template" });
  stored = patchDraft(stored, { title: "Typed since" });
  expect(readDraft(patchDraft(stored, { body }))).toEqual({ body: "Mine", title: "Typed since" });
});

test("a draft with nothing changed is no draft", () => {
  expect(patchDraft(patchDraft("", { body: "Template" }), { body: undefined })).toBe("");
  expect(readDraft("not json")).toEqual({});
});
