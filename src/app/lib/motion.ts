/**
 * DESIGN.md › Motion vocabulary, shared by framer-motion and WAAPI code.
 * One curve, three durations; translation never exceeds 8px.
 */
export const EASE = [0.16, 1, 0.3, 1] as const;
export const EASE_CSS = "cubic-bezier(0.16, 1, 0.3, 1)";
export const DURATION = { quick: 120, base: 160, move: 200 } as const;
