export type FormatKind =
  | "heading"
  | "bold"
  | "italic"
  | "quote"
  | "code"
  | "link"
  | "bullets"
  | "numbers"
  | "tasks";

type Formatted = { value: string; start: number; end: number };

const WRAP = { bold: "**", italic: "_" } as const;
const PREFIX = {
  heading: { add: () => "### ", has: /^#{1,6} / },
  quote: { add: () => "> ", has: /^> ?/ },
  tasks: { add: () => "- [ ] ", has: /^- \[[ xX]\] / },
  bullets: { add: () => "- ", has: /^[-*+] (?!\[[ xX]\] )/ },
  numbers: { add: (i: number) => `${i + 1}. `, has: /^\d+\. / },
} as const;

/** Applies a formatting button to the selection; pressing it again undoes it. */
export function formatMarkdown(
  value: string,
  start: number,
  end: number,
  kind: FormatKind,
): Formatted {
  const selected = value.slice(start, end);
  const replace = (text: string, from: number, to: number, cut = [start, end]): Formatted => ({
    value: value.slice(0, cut[0]) + text + value.slice(cut[1]),
    start: from,
    end: to,
  });

  if (kind === "bold" || kind === "italic") return wrap(WRAP[kind]);
  if (kind === "code") {
    if (!selected.includes("\n")) return wrap("`");
    return replace(`\`\`\`\n${selected}\n\`\`\``, start + 4, start + 4 + selected.length);
  }
  if (kind === "link") {
    const isUrl = /^https?:\/\/\S+$/.test(selected);
    const text = isUrl ? `[](${selected})` : `[${selected}](url)`;
    // Leaves the cursor on the half that still needs typing.
    return isUrl
      ? replace(text, start + 1, start + 1)
      : replace(text, start + selected.length + 3, start + selected.length + 6);
  }

  const { add, has } = PREFIX[kind];
  const from = value.lastIndexOf("\n", start - 1) + 1;
  const newline = value.indexOf("\n", end);
  const to = newline < 0 ? value.length : newline;
  const lines = value.slice(from, to).split("\n");
  const on = lines.every((line) => has.test(line));
  const text = lines.map((line, i) => (on ? line.replace(has, "") : add(i) + line)).join("\n");
  if (start === end) {
    const at = Math.max(from, start + text.length - (to - from));
    return replace(text, at, at, [from, to]);
  }
  return replace(text, from, from + text.length, [from, to]);

  function wrap(mark: string): Formatted {
    const n = mark.length;
    if (value.slice(start - n, start) === mark && value.slice(end, end + n) === mark)
      return replace(selected, start - n, end - n, [start - n, end + n]);
    return replace(mark + selected + mark, start + n, end + n);
  }
}
