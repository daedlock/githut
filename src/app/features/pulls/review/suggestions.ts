/**
 * Suggested changes: ```suggestion blocks in review comments. A block replaces
 * the lines its comment is on, so everything here works on exact line ranges
 * and keeps the file's own line endings.
 */

export type SuggestionEdit = {
  /** 1-indexed, inclusive. */
  startLine: number;
  endLine: number;
  /** The block's lines. None at all means "delete these lines". */
  lines: string[];
};

export type ApplyResult =
  | { ok: true; text: string }
  | { ok: false; reason: "overlap" | "out-of-range" | "no-change" };

const FENCE = /^ {0,3}(`{3,}|~{3,})\s*(\S*)/;

/** Every suggestion block in a comment, as the lines it holds. */
export function parseSuggestions(body: string): string[][] {
  const out: string[][] = [];
  let open: { fence: string; lines: string[] | null } | null = null;
  for (const line of body.split(/\r?\n/)) {
    const m = FENCE.exec(line);
    if (!open) {
      if (m) open = { fence: m[1]!, lines: m[2]!.toLowerCase() === "suggestion" ? [] : null };
      continue;
    }
    const closes = m && !m[2] && m[1]![0] === open.fence[0] && m[1]!.length >= open.fence.length;
    if (closes) {
      if (open.lines) out.push(open.lines);
      open = null;
    } else {
      open.lines?.push(line);
    }
  }
  return out;
}

/** A suggestion block holding `lines`, fenced so code with backticks survives. */
export function suggestionBlock(lines: string[]): string {
  const longest = Math.max(0, ...lines.map((l) => /`+/.exec(l)?.[0].length ?? 0));
  const fence = "`".repeat(Math.max(3, longest + 1));
  return [`${fence}suggestion`, ...lines, fence].join("\n");
}

/** Add a suggestion for `lines` to what is already written. */
export function insertSuggestion(body: string, lines: string[]): string {
  const block = suggestionBlock(lines);
  const text = body.trimEnd();
  return text ? `${text}\n\n${block}\n` : `${block}\n`;
}

/** Apply several suggestions to one file at once. */
export function applySuggestions(text: string, edits: SuggestionEdit[]): ApplyResult {
  // Each entry keeps its own ending, so a mixed file stays mixed.
  const rows = text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const sorted = [...edits].sort((a, b) => a.startLine - b.startLine);
  for (const [i, e] of sorted.entries()) {
    if (e.startLine < 1 || e.endLine < e.startLine || e.endLine > rows.length)
      return { ok: false, reason: "out-of-range" };
    if (i > 0 && e.startLine <= sorted[i - 1]!.endLine) return { ok: false, reason: "overlap" };
  }
  const ending = (row: string | undefined) => (row ? (/\r?\n$/.exec(row)?.[0] ?? "") : "");
  for (const e of sorted.reverse()) {
    const eol = ending(rows[e.startLine - 1]) || ending(rows[0]) || "\n";
    const last = ending(rows[e.endLine - 1]);
    const next = e.lines.map(
      (line, i) => line.replace(/\r$/, "") + (i === e.lines.length - 1 ? last : eol),
    );
    rows.splice(e.startLine - 1, e.endLine - e.startLine + 1, ...next);
    // The file had no final newline and its end was deleted: keep it that way.
    if (next.length === 0 && last === "" && rows.length)
      rows[rows.length - 1] = rows[rows.length - 1]!.replace(/\r?\n$/, "");
  }
  const result = rows.join("");
  return result === text ? { ok: false, reason: "no-change" } : { ok: true, text: result };
}
