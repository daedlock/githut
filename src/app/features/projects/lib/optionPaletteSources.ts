/**
 * Reads every Githut palette straight from the CSS (tokens.css defaults, light
 * and dark, and each themes/*.css block) so the option-colour test can never
 * drift from the themes. Bun/Node only (test and scripts).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DARK_DATA_THEMES } from "@/app/stores/theme";
import {
  DEFAULT_OVERRIDES,
  DERIVED,
  type Overrides,
  type Palette,
  parseColor,
  readPalette,
} from "./optionPalette";

const STYLES = join(import.meta.dir, "../../../styles");

/** The `--sem-l` / `--sem-c` status colours tokens.css derives. */
function semantic(l: number, c: number) {
  return {
    success: { l, c, h: 145 },
    warning: { l, c, h: 85 },
    danger: { l, c, h: 25 },
    merged: { l, c, h: 295 },
  };
}
const num = (css: string, name: string) => {
  const m = css.match(new RegExp(`--${name}:\\s*([\\d.-]+)`));
  return m ? Number(m[1]) : undefined;
};
const literal = (css: string, name: string) =>
  css.match(new RegExp(`--color-${name}:\\s*(oklch\\([^)]*\\)|#[0-9a-fA-F]{6})`))?.[1];

/** Overrides declared in a CSS block (missing values inherit `base`). */
export function readOverrides(css: string, base: Overrides = DEFAULT_OVERRIDES): Overrides {
  const o = structuredClone(base);
  for (const d of DERIVED) {
    o[d] = {
      h: num(css, `option-h-${d}`) ?? base[d].h,
      dl: num(css, `option-l-${d}`) ?? base[d].dl,
      cs: num(css, `option-c-${d}`) ?? base[d].cs,
    };
  }
  return o;
}

export type PaletteSource = {
  palette: Palette;
  overrides: Overrides;
  file: string;
  selector: string;
};

export function loadPalettes(): PaletteSource[] {
  const tokens = readFileSync(join(STYLES, "tokens.css"), "utf8");
  const themeBlock = tokens.slice(tokens.indexOf("@theme"), tokens.indexOf("\n}\n") + 2);
  const darkStart = tokens.indexOf("\n.dark {");
  const darkBlock = tokens.slice(darkStart, tokens.indexOf("\n}\n", darkStart) + 2);
  const rootStart = tokens.indexOf("\n:root {");
  const rootBlock =
    rootStart >= 0 ? tokens.slice(rootStart, tokens.indexOf("\n}\n", rootStart) + 2) : "";

  const lightBase = readOverrides(rootBlock);
  const darkBase = readOverrides(darkBlock, lightBase);
  const light: Palette = {
    name: "default-light",
    brand: parseColor(literal(themeBlock, "brand")!),
    muted: parseColor(literal(themeBlock, "fg-muted")!),
    ...semantic(num(themeBlock, "sem-l")!, num(themeBlock, "sem-c")!),
  };
  const dark: Palette = {
    name: "default-dark",
    brand: parseColor(literal(darkBlock, "brand")!),
    muted: parseColor(literal(darkBlock, "fg-muted")!),
    ...semantic(num(darkBlock, "sem-l")!, num(darkBlock, "sem-c")!),
  };
  const out: PaletteSource[] = [
    { palette: light, overrides: lightBase, file: "tokens.css", selector: ":root" },
    { palette: dark, overrides: darkBase, file: "tokens.css", selector: ".dark" },
  ];
  for (const file of readdirSync(join(STYLES, "themes")).sort()) {
    const css = readFileSync(join(STYLES, "themes", file), "utf8");
    // Whole rule blocks: one or more [data-theme] selectors, then the body.
    for (const match of css.matchAll(/((?:\[data-theme="[^"]+"\]\s*,?\s*)+)\{([^}]*)\}/g)) {
      const names = [...match[1]!.matchAll(/\[data-theme="([^"]+)"\]/g)].map((m) => m[1]!);
      const body = match[2]!;
      if (!/--color-brand:/.test(body)) continue;
      for (const name of names) {
        const isDark = DARK_DATA_THEMES.has(name) || name.endsWith("-dark");
        out.push({
          palette: readPalette(name, body, isDark ? dark : light),
          overrides: readOverrides(body, isDark ? darkBase : lightBase),
          file: `themes/${file}`,
          selector: `[data-theme="${names[0]}"]`,
        });
      }
    }
  }
  return out;
}
