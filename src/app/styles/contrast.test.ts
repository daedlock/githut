import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { luminance } from "./contrast";

/**
 * Text has to stay readable in every palette. Muted keeps a clear step above
 * faint, so the hierarchy survives faint being legible.
 */
const MINIMUM: Record<string, number> = {
  fg: 7,
  "fg-muted": 5.5,
  "fg-faint": 4.5,
  brand: 4.5,
  success: 4.5,
  danger: 4.5,
  warning: 4.5,
};

const THEMES = join(import.meta.dir, "themes");
const palettes = readdirSync(THEMES).flatMap((file) => {
  const css = readFileSync(join(THEMES, file), "utf8");
  const blocks = [...css.matchAll(/((?:\[data-theme="[^"]+"\][,\s]*)+)\{([^}]*)\}/g)];
  const names = new Set(blocks.flatMap((b) => [...b[1]!.matchAll(/"([^"]+)"/g)].map((m) => m[1]!)));
  return [...names].map((name) => ({
    name,
    css: blocks
      .filter((b) => b[1]!.includes(`"${name}"`))
      .map((b) => b[2])
      .join("\n"),
  }));
});

const token = (css: string, name: string) =>
  css.match(new RegExp(`--color-${name}:\\s*(oklch\\([^)]*\\)|#[0-9a-fA-F]{6})`))?.[1];
const ratio = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

test.each(palettes)("$name is readable", ({ css }) => {
  const bg = token(css, "bg")!;
  const low: string[] = [];
  for (const [name, minimum] of Object.entries(MINIMUM)) {
    const value = token(css, name);
    if (value && ratio(value, bg) < minimum) low.push(`${name} ${ratio(value, bg).toFixed(2)}`);
  }
  const onBrand = ratio(token(css, "brand-fg")!, token(css, "brand")!);
  if (onBrand < 4.5) low.push(`brand-fg on brand ${onBrand.toFixed(2)}`);
  expect(low).toEqual([]);
});
