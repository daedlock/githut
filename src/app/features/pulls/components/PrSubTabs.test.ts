import { describe, expect, test } from "bun:test";
import { getActivePrSubTab } from "./PrSubTabs";

describe("pull request subnavigation", () => {
  test("matches the pull request detail routes", () => {
    expect(
      getActivePrSubTab("/getnickai/nickai-app/pull/586", "getnickai", "nickai-app", 586),
    ).toBe("conversation");
    expect(
      getActivePrSubTab("/getnickai/nickai-app/pull/586/commits", "getnickai", "nickai-app", 586),
    ).toBe("commits");
    expect(
      getActivePrSubTab("/getnickai/nickai-app/pull/586/checks", "getnickai", "nickai-app", 586),
    ).toBe("checks");
  });

  test("marks Files changed active on the diff page, and nothing for another pull request", () => {
    expect(getActivePrSubTab("/getnickai/nickai-app/pr/586", "getnickai", "nickai-app", 586)).toBe(
      "files",
    );
    expect(
      getActivePrSubTab("/getnickai/nickai-app/pull/587", "getnickai", "nickai-app", 586),
    ).toBeNull();
  });
});
