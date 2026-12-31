import { expect, test } from "bun:test";
import { type RelatedItem, searchResults } from "./relations";

const data = [{ id: "I_1" }] as RelatedItem[];
const loaded = { data, error: null, isLoading: false, isPlaceholderData: false };

test("offers only what answers the text in the box", () => {
  expect(searchResults(" crash ", "crash", loaded)).toMatchObject({
    results: data,
    isSearching: false,
  });
  // Typed on, not searched yet.
  expect(searchResults("#45", "", loaded)).toMatchObject({ results: [], isSearching: true });
  expect(searchResults("#45", "#45", { ...loaded, isPlaceholderData: true })).toMatchObject({
    results: [],
    isSearching: true,
  });
  expect(
    searchResults("#45", "#45", { ...loaded, data: undefined, isLoading: true }),
  ).toMatchObject({ results: [], isSearching: true });
});

test("an error belongs to the text it was for", () => {
  const failed = { ...loaded, data: undefined, error: new Error("no") };
  expect(searchResults("a", "a", failed).error).toBe(failed.error);
  expect(searchResults("ab", "a", failed).error).toBeNull();
});
