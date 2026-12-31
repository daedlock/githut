/** Markdown that quotes `text`, ready to be answered below it. */
export function quoted(text: string): string {
  const lines = text
    // Hidden notes from templates and bots aren't part of what was said.
    .replace(/<!--[\s\S]*?-->/g, "")
    .trim()
    .split(/\r?\n/);
  return `${lines.map((line) => (line ? `> ${line}` : ">")).join("\n")}\n\n`;
}
