import { afterEach, beforeEach, expect, test } from "bun:test";
import { currentOwner, type StorageOwner } from "@/app/stores/accountStorage";
import { useAuthStore } from "@/app/stores/auth";
import { draftKey, draftPage, useDraftsStore } from "@/app/stores/drafts";
import { finishReview, type PendingComment, useReviewStore } from "./review";

const page = draftPage("o", "r", 1);
const comment = { path: "a.ts", side: "RIGHT", line: 1, body: "first" } as const;
const store = () => useReviewStore.getState();
const drafts = () => Object.keys(useDraftsStore.getState().drafts);
let owner: StorageOwner;
let pending: PendingComment[];

const reset = () => {
  useReviewStore.setState({ modeByPr: {}, pendingByPr: {}, composerByPr: {} });
  useDraftsStore.setState({ drafts: {} });
};

beforeEach(() => {
  useAuthStore.setState({ token: "t", accountId: 1 });
  reset();
  owner = currentOwner();
  store().startReview("o", "r", 1);
  store().addPending("o", "r", 1, comment);
  store().addPending("o", "r", 1, { ...comment, body: "second" });
  useDraftsStore.getState().setDraft(draftKey(page, "review"), "Summary");
  pending = store().pendingByPr[page]!;
});

afterEach(() => {
  reset();
  useAuthStore.setState({ token: null, accountId: null });
});

test("a submitted review leaves nothing behind", () => {
  finishReview(owner, "o", "r", 1, { pending, body: "Summary" });
  expect(store().pendingByPr).toEqual({});
  expect(store().modeByPr).toEqual({});
  expect(drafts()).toEqual([]);
});

test("what was written while it was sent stays", () => {
  store().updatePending("o", "r", 1, pending[1]!.id, "second, edited");
  store().addPending("o", "r", 1, { ...comment, body: "third" });
  store().openComposer("o", "r", 1, { path: "a.ts", side: "RIGHT", line: 4 });
  useDraftsStore.getState().setDraft(draftKey(page, "inline:a.ts:RIGHT:4"), "Half");
  useDraftsStore.getState().setDraft(draftKey(page, "review"), "Summary, edited");
  finishReview(owner, "o", "r", 1, { pending, body: "Summary" });
  expect(store().pendingByPr[page]?.map((c) => c.body)).toEqual(["second, edited", "third"]);
  expect(store().composerByPr[page]?.line).toBe(4);
  expect(store().modeByPr[page]).toBe(true);
  expect(drafts()).toHaveLength(2);
});

test("an inline draft alone keeps the review open", () => {
  useDraftsStore.getState().setDraft(draftKey(page, "inline:a.ts:RIGHT:4"), "Half");
  finishReview(owner, "o", "r", 1, { pending, body: "Summary" });
  expect(store().modeByPr[page]).toBe(true);
  expect(drafts()).toEqual([draftKey(page, "inline:a.ts:RIGHT:4")]);
});
