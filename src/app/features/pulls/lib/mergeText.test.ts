import { expect, test } from "bun:test";
import { mergeText } from "./mergeText";

const defaults = { title: "Fix it (#1)", body: "* one" };

test("GitHub's text is used until it's edited, and clearing it is an edit", () => {
  expect(mergeText(undefined, defaults)).toEqual(defaults);
  expect(mergeText({ body: "" }, defaults)).toEqual({ title: "Fix it (#1)", body: "" });
});

test("without GitHub's text, only what was typed is sent", () => {
  expect(mergeText(undefined, undefined)).toStrictEqual({ title: undefined, body: undefined });
  expect(mergeText({ title: "Mine" }, undefined).body).toBeUndefined();
});
