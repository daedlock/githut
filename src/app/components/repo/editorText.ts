import type { RepoFile } from "@/app/hooks/useRepoFile";

export type Eol = "\n" | "\r\n";

/** A textarea only holds "\n", so the file's own line ending is put back when it is saved. */
export function fromFile(content: string): { text: string; eol: Eol; mixed: boolean } {
  const endings = content.match(/\r\n|\r|\n/g) ?? [];
  const crlf = endings.filter((ending) => ending === "\r\n").length;
  return {
    text: content.replace(/\r\n?/g, "\n"),
    eol: crlf * 2 > endings.length ? "\r\n" : "\n",
    mixed: new Set(endings).size > 1,
  };
}

export function toBytes(text: string, eol: Eol, bom: boolean): Uint8Array {
  const body = eol === "\n" ? text : text.replace(/\n/g, eol);
  return new TextEncoder().encode(bom ? `﻿${body}` : body);
}

/** What one press of Tab adds: what the file already uses, or two spaces. */
export function indentUnit(text: string): string {
  let tabs = 0;
  const widths = new Map<number, number>();
  let previous = 0;
  for (const line of text.split("\n", 2_000)) {
    if (!line.trim()) continue;
    if (line.startsWith("\t")) {
      tabs++;
      continue;
    }
    const spaces = line.length - line.trimStart().length;
    // The step between lines, not the depth: eight spaces may be four levels of two.
    const step = Math.abs(spaces - previous);
    if (step > 1 && step <= 8) widths.set(step, (widths.get(step) ?? 0) + 1);
    previous = spaces;
  }
  const [width, count] = [...widths].sort((a, b) => b[1] - a[1])[0] ?? [2, 0];
  return tabs > count ? "\t" : " ".repeat(width);
}

export type Edit = {
  /** The range to replace, what goes there, and the selection afterwards. */
  from: number;
  to: number;
  insert: string;
  start: number;
  end: number;
};

/** Tab and Shift-Tab over the selected lines, or null when nothing would change. */
export function indentEdit(
  text: string,
  start: number,
  end: number,
  unit: string,
  outdent: boolean,
): Edit | null {
  if (start === end && !outdent)
    return {
      from: start,
      to: end,
      insert: unit,
      start: start + unit.length,
      end: end + unit.length,
    };
  const from = text.lastIndexOf("\n", start - 1) + 1;
  // A selection ending at the start of a line doesn't include that line.
  const last = end > start && text[end - 1] === "\n" ? end - 1 : end;
  const next = text.indexOf("\n", last);
  const to = next === -1 ? text.length : next;
  const lines = text.slice(from, to).split("\n");
  let firstChange = 0;
  let total = 0;
  const changed = lines.map((line, i) => {
    let delta: number;
    let result: string;
    if (outdent) {
      const removable = line.startsWith("\t")
        ? 1
        : Math.min(line.length - line.replace(/^ +/, "").length, unit === "\t" ? 8 : unit.length);
      result = line.slice(removable);
      delta = -removable;
    } else {
      result = line ? unit + line : line;
      delta = line ? unit.length : 0;
    }
    if (i === 0) firstChange = delta;
    total += delta;
    return result;
  });
  if (total === 0) return null;
  return {
    from,
    to,
    insert: changed.join("\n"),
    start: Math.max(from, start + firstChange),
    end: Math.max(from, end + total),
  };
}

/** The indentation of the line the caret is on, for the line Enter starts. */
export function currentIndent(text: string, caret: number): string {
  const line = text.slice(text.lastIndexOf("\n", caret - 1) + 1, caret);
  return line.match(/^[ \t]*/)?.[0] ?? "";
}

export function pathProblem(path: string): string | null {
  if (!path.trim()) return "Give the file a name.";
  if (path.startsWith("/")) return "Leave out the slash at the start.";
  if (path.endsWith("/")) return "Add a file name after the last slash.";
  const parts = path.split("/");
  if (parts.some((part) => !part)) return "There are two slashes in a row.";
  if (parts.some((part) => part === "." || part === ".."))
    return 'Folders can\'t be named "." or "..".';
  if (parts.some((part) => part.toLowerCase() === ".git")) return "Git keeps .git for itself.";
  return null;
}

/** A textarea holds the whole file at once, which gets slow well before GitHub's limits. */
export const EDIT_BYTES = 1024 * 1024;

/** Why this file can't be edited as text here, or null when it can. */
export function editProblem(file: RepoFile): string | null {
  if (file.kind === "submodule") return "This is a submodule: a link to another repository.";
  if (file.kind === "symlink") return "This is a symbolic link. Change it with git.";
  if (file.lfs) return "This file is stored with Git LFS. Change it with git.";
  if (file.kind === "binary") return "This file isn't text. Upload a new version to replace it.";
  if (file.kind === "oversize" || file.size > EDIT_BYTES)
    return "This file is over 1 MB, too large to edit here. Change it with git.";
  if (file.encoding && file.encoding !== "utf-8")
    return `This file is saved as ${file.encoding}. Editing it here would change its encoding.`;
  if (/\r(?!\n)/.test(file.content))
    return "This file has old Mac line endings (CR), which editing here would change. Change it with git.";
  return null;
}
