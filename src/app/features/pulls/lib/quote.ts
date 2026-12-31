/** The draft with `body` quoted at its end, ready for the reply below it. */
export function appendQuote(draft: string, body: string): string {
  const quoted = body
    .trim()
    .split(/\r?\n/)
    .map((line) => (line.trim() ? `> ${line}` : ">"))
    .join("\n");
  const before = draft.trimEnd();
  return `${before ? `${before}\n\n` : ""}${quoted}\n\n`;
}
