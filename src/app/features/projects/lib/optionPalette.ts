/**
 * GitHub project option colours, checked against every Githut palette.
 * Used by optionColors.test.ts and by scripts that propose per-theme overrides.
 * See docs/design/projects.md §4.
 */
export type Lch = { l: number; c: number; h: number };
const lin = (v: number) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
export function parseColor(value: string): Lch {
  const v = value.trim();
  if (v.startsWith("oklch")) {
    const [l, c, h] = (v.match(/[\d.]+/g) ?? []).map(Number);
    return { l: l!, c: c!, h: h ?? 0 };
  }
  const n = v.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => lin(Number.parseInt(n.slice(i, i + 2), 16)));
  const l = Math.cbrt(0.4122214708 * r! + 0.5363325363 * g! + 0.0514459929 * b!);
  const m = Math.cbrt(0.2119034982 * r! + 0.6806995451 * g! + 0.1073969566 * b!);
  const s = Math.cbrt(0.0883024619 * r! + 0.2817188376 * g! + 0.6299787005 * b!);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { l: L, c: Math.hypot(A, B), h: ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360 };
}
export function deltaE(a: Lch, b: Lch) {
  const rad = Math.PI / 180;
  const ax = a.c * Math.cos(a.h * rad),
    ay = a.c * Math.sin(a.h * rad);
  const bx = b.c * Math.cos(b.h * rad),
    by = b.c * Math.sin(b.h * rad);
  return Math.hypot(a.l - b.l, ax - bx, ay - by);
}

export type Palette = {
  name: string;
  brand: Lch;
  success: Lch;
  warning: Lch;
  danger: Lch;
  merged: Lch;
  muted: Lch;
};
export type Derived = { h: number; dl: number; cs: number };
export type Overrides = { blue: Derived; orange: Derived; pink: Derived };
export const DEFAULT_OVERRIDES: Overrides = {
  blue: { h: 250, dl: 0, cs: 1 },
  orange: { h: 60, dl: 0, cs: 1 },
  pink: { h: 350, dl: 0, cs: 1 },
};

export function optionColors(p: Palette, o: Overrides): Record<string, Lch> {
  const from = (base: Lch, d: Derived): Lch => ({ l: base.l + d.dl, c: base.c * d.cs, h: d.h });
  return {
    gray: p.muted,
    blue: from(p.success, o.blue),
    green: p.success,
    yellow: p.warning,
    orange: from(p.warning, o.orange),
    red: p.danger,
    pink: from(p.danger, o.pink),
    purple: p.merged,
  };
}
export const DERIVED = ["blue", "orange", "pink"] as const;
export const MIN_DELTA = 0.08;
/** The brand check keeps a 0.01 buffer above the spec's 0.08 so small token edits don't tip a palette over. */
export const MIN_BRAND_DELTA = 0.09;

/** Violations of §4: derived options vs brand, and every pair involving a derived option. */
export function violations(p: Palette, o: Overrides) {
  const colors = optionColors(p, o);
  const out: string[] = [];
  for (const d of DERIVED) {
    const e = deltaE(colors[d]!, p.brand);
    if (e < MIN_BRAND_DELTA) out.push(`${p.name}: ${d} vs brand ΔE ${e.toFixed(3)}`);
    for (const [k, v] of Object.entries(colors)) {
      if (k === d || (DERIVED.includes(k as never) && k < d)) continue;
      const pe = deltaE(colors[d]!, v);
      if (pe < MIN_DELTA) out.push(`${p.name}: ${d} vs ${k} ΔE ${pe.toFixed(3)}`);
    }
  }
  return out;
}

/** Parse a CSS block's custom properties (only literal colour values). */
export function readPalette(name: string, css: string, fallback?: Partial<Palette>): Palette {
  const get = (k: string) => css.match(new RegExp(`--color-${k}:\\s*([^;]+);`))?.[1]?.trim();
  const pick = (k: string, key: keyof Palette): Lch => {
    const raw = get(k);
    if (raw && (raw.startsWith("#") || raw.startsWith("oklch(0") || /^oklch\(\d/.test(raw)))
      return parseColor(raw);
    const fb = fallback?.[key];
    if (!fb || typeof fb === "string") throw new Error(`${name}: no literal --color-${k}`);
    return fb as Lch;
  };
  return {
    name,
    brand: pick("brand", "brand"),
    success: pick("success", "success"),
    warning: pick("warning", "warning"),
    danger: pick("danger", "danger"),
    merged: pick("pr-merged", "merged"),
    muted: pick("fg-muted", "muted"),
  };
}

/** Each derived option stays within ±25° of its nominal hue, so orange still reads orange. */
const HUE_WINDOW = 25;
const angle = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

/**
 * The cheapest overrides that satisfy §4, or null. Cost prefers small hue
 * moves, then lightness, then chroma boosts (only low-chroma themes need them).
 */
export function proposeOverrides(p: Palette): Overrides | null {
  if (violations(p, DEFAULT_OVERRIDES).length === 0) return DEFAULT_OVERRIDES;
  const options = (nominal: number) => {
    const out: { d: Derived; cost: number }[] = [];
    for (let dh = -HUE_WINDOW; dh <= HUE_WINDOW; dh += 5)
      for (let dl = -0.16; dl <= 0.1601; dl += 0.02)
        for (const cs of [1, 1.3, 1.6])
          out.push({
            d: { h: (nominal + dh + 360) % 360, dl: Math.round(dl * 100) / 100, cs },
            cost: Math.abs(dh) / 25 + Math.abs(dl) / 0.04 + (cs - 1) * 10,
          });
    return out.sort((a, b) => a.cost - b.cost);
  };
  const lists = DERIVED.map((d) => options(DEFAULT_OVERRIDES[d].h));
  // Greedy per option (each list is cost-sorted), checking pairs among derived too.
  const o: Overrides = structuredClone(DEFAULT_OVERRIDES);
  for (let i = 0; i < DERIVED.length; i++) {
    const key = DERIVED[i]!;
    const hit = lists[i]!.find(({ d }) => {
      const trial = { ...o, [key]: d };
      return !violations(p, trial).some(
        (v) =>
          v.includes(`: ${key} vs`) &&
          !DERIVED.slice(i + 1).some(
            (later) => v.endsWith(`vs ${later} ΔE`) || v.includes(`vs ${later} `),
          ),
      );
    });
    if (!hit) return null;
    o[key] = hit.d;
  }
  return violations(p, o).length === 0 ? o : null;
}
export { angle };
