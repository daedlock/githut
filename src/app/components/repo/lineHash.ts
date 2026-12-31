export type LineRange = { start: number; end: number };

/** `#L10`, `#L10-L20`, `#L10-20` and GitHub's column form `#L10C3-L20C8`. */
export function parseLineHash(hash: string): LineRange | undefined {
  const match = /^#?L(\d+)(?:C\d+)?(?:-L?(\d+)(?:C\d+)?)?$/i.exec(hash);
  if (!match) return undefined;
  return lineRange(Number(match[1]), Number(match[2] ?? match[1]));
}

/** What someone types into "Go to line": `12`, `12-20`, `L12-L20`. */
export function parseLineInput(input: string): LineRange | undefined {
  const match = /^L?(\d+)(?:\s*[-:]\s*L?(\d+))?$/i.exec(input.trim());
  if (!match) return undefined;
  return lineRange(Number(match[1]), Number(match[2] ?? match[1]));
}

function lineRange(a: number, b: number): LineRange | undefined {
  if (a < 1 || b < 1) return undefined;
  return a <= b ? { start: a, end: b } : { start: b, end: a };
}

/** The hash for a range, without the `#`. */
export function lineHash(range: LineRange | undefined): string {
  if (!range) return "";
  return range.start === range.end ? `L${range.start}` : `L${range.start}-L${range.end}`;
}

/** A click picks one line; shift-click stretches from the line picked before. */
export function nextLineRange(
  current: LineRange | undefined,
  line: number,
  extend: boolean,
): LineRange {
  if (!extend || !current) return { start: line, end: line };
  // Stretch from the far end, so shift-clicking inside a range shrinks it.
  return line < current.start
    ? { start: line, end: current.end }
    : { start: current.start, end: line };
}
