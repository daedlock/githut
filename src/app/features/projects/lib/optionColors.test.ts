import { expect, test } from "bun:test";
import { DERIVED, MIN_BRAND_DELTA, MIN_DELTA, violations } from "./optionPalette";
import { loadPalettes } from "./optionPaletteSources";

// docs/design/projects.md §4: every derived project option colour stays at least
// 0.08 OKLab ΔE from the brand and from every other option, in every palette.
const palettes = loadPalettes();

test("reads every palette from the CSS", () => {
  expect(palettes.length).toBeGreaterThanOrEqual(19);
});

for (const { palette, overrides, file } of palettes) {
  test(`${palette.name} (${file}) keeps option colours distinct`, () => {
    expect(violations(palette, overrides)).toEqual([]);
  });
}

test("derived hues stay in their family (±25° of nominal)", () => {
  const nominal = { blue: 250, orange: 60, pink: 350 } as const;
  for (const { palette, overrides } of palettes)
    for (const d of DERIVED) {
      const diff = Math.abs(((overrides[d].h - nominal[d] + 540) % 360) - 180);
      expect({ palette: palette.name, option: d, diff: diff <= 25 }).toEqual({
        palette: palette.name,
        option: d,
        diff: true,
      });
    }
  expect(MIN_BRAND_DELTA).toBeGreaterThan(MIN_DELTA);
});
