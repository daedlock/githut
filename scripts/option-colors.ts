#!/usr/bin/env bun
/**
 * Writes the project option-colour overrides (docs/design/projects.md §4) into
 * tokens.css and every themes/*.css block, computed by proposeOverrides().
 * Run after changing a palette: `bun scripts/option-colors.ts`. The test
 * (optionColors.test.ts) then verifies the CSS.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  DERIVED,
  type Overrides,
  proposeOverrides,
} from "../src/app/features/projects/lib/optionPalette";
import { loadPalettes } from "../src/app/features/projects/lib/optionPaletteSources";

const STYLES = join(import.meta.dir, "../src/app/styles");
const MARK = "/* project option colours (scripts/option-colors.ts) */";
const decl = (o: Overrides, indent = "  ") =>
  DERIVED.map(
    (d) =>
      `${indent}--option-h-${d}: ${o[d].h}; --option-l-${d}: ${o[d].dl}; --option-c-${d}: ${o[d].cs};`,
  ).join("\n");

function inject(css: string, selector: string, body: string) {
  // Replace a previous generated chunk, else append before the block's closing brace.
  const start = css.indexOf(selector);
  if (start < 0) throw new Error(`selector ${selector} not found`);
  const open = css.indexOf("{", start);
  let depth = 0;
  let close = open;
  for (; close < css.length; close++) {
    if (css[close] === "{") depth++;
    if (css[close] === "}" && --depth === 0) break;
  }
  let block = css.slice(open, close);
  const prev = block.indexOf(`  ${MARK}`);
  block = `${(prev >= 0 ? block.slice(0, prev) : block).trimEnd()}\n`;
  return `${css.slice(0, open)}${block}\n  ${MARK}\n${body}\n${css.slice(close)}`;
}

const files = new Map<string, string>();
const read = (f: string) => files.get(f) ?? readFileSync(join(STYLES, f), "utf8");
const done = new Set<string>();
for (const src of loadPalettes()) {
  const o = proposeOverrides(src.palette);
  if (!o) throw new Error(`No passing option colours for ${src.palette.name}`);
  // Multi-selector theme blocks (ember, ember-soft) share one declaration; use the first.
  const key = `${src.file}|${src.selector}`;
  if (done.has(key)) continue;
  done.add(key);
  let css = read(src.file);
  if (src.selector === ":root" && !css.includes("\n:root {")) {
    const end = css.indexOf("\n}\n", css.indexOf("@theme")) + 3;
    css = `${css.slice(0, end)}\n:root {\n}\n${css.slice(end)}`;
  }
  const selector =
    src.selector === ":root" ? "\n:root {" : src.selector === ".dark" ? "\n.dark {" : src.selector;
  css = inject(css, selector, decl(o));
  files.set(src.file, css);
  console.log(src.palette.name.padEnd(18), JSON.stringify(o));
}
for (const [f, css] of files) writeFileSync(join(STYLES, f), css);
