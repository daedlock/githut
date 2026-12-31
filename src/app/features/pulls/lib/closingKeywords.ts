/**
 * The "Closes #12" lines GitHub reads from a pull request's description: they
 * link an issue and close it when the pull request merges into the default branch.
 */

export type ClosingReference = { repository: string; number: number };

const REFERENCE =
  /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?\s+(?:([\w.-]+\/[\w.-]+)?#|https?:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/issues\/)(\d+)\b/gi;

/** Same length with code replaced by spaces, so offsets still point into the original. */
const withoutCode = (text: string) =>
  text.replace(/```[\s\S]*?(?:```|$)|`[^`\n]*`/g, (code) => code.replace(/[^\n]/g, " "));

function matches(body: string, repository: string) {
  return [...withoutCode(body).matchAll(REFERENCE)].map((match) => ({
    repository: match[1] ?? match[2] ?? repository,
    number: Number(match[3]),
    start: match.index,
    end: match.index + match[0].length,
  }));
}

const same = (a: ClosingReference, b: ClosingReference) =>
  a.number === b.number && a.repository.toLowerCase() === b.repository.toLowerCase();

/** Issues the text closes, once each. `repository` is the one a bare `#12` means. */
export function closingReferences(body: string, repository: string): ClosingReference[] {
  const found: ClosingReference[] = [];
  for (const { repository: repo, number } of matches(body, repository)) {
    const reference = { repository: repo, number };
    if (!found.some((other) => same(other, reference))) found.push(reference);
  }
  return found;
}

/** Adds `Closes #12` on its own line, next to the ones already there. */
export function addClosingReference(
  body: string,
  issue: ClosingReference,
  repository: string,
): string {
  if (closingReferences(body, repository).some((other) => same(other, issue))) return body;
  const target =
    issue.repository.toLowerCase() === repository.toLowerCase()
      ? `#${issue.number}`
      : `${issue.repository}#${issue.number}`;
  const text = body.trimEnd();
  if (!text) return `Closes ${target}`;
  const lastLine = text.slice(text.lastIndexOf("\n") + 1);
  const joins = matches(lastLine, repository).some(({ start }) => start === 0);
  return `${text}${joins ? "\n" : "\n\n"}Closes ${target}`;
}

/** Takes the closing words for one issue out. Unchanged when the text has none. */
export function removeClosingReference(
  body: string,
  issue: ClosingReference,
  repository: string,
): string {
  let text = body;
  for (const match of matches(body, repository).reverse()) {
    if (!same(match, issue)) continue;
    const lineStart = text.lastIndexOf("\n", match.start - 1) + 1;
    const nextBreak = text.indexOf("\n", match.end);
    const lineEnd = nextBreak === -1 ? text.length : nextBreak;
    const rest = (text.slice(lineStart, match.start) + text.slice(match.end, lineEnd))
      .replace(/^[\s,]+|[\s,]+$/g, "")
      .replace(/\s*,\s*,\s*/g, ", ");
    const bare = /^[-*.\s]*$/.test(rest);
    text = bare
      ? text.slice(0, lineStart) + text.slice(Math.min(lineEnd + 1, text.length))
      : text.slice(0, lineStart) + rest + text.slice(lineEnd);
  }
  return text === body ? body : text.trimEnd();
}
