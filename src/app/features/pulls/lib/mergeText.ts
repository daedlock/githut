export type MergeText = { title: string; body: string };

/** What was typed, else GitHub's own text, else undefined: unknown isn't empty. */
export function mergeText(
  edits: Partial<MergeText> | undefined,
  defaults: MergeText | undefined,
): Partial<MergeText> {
  return {
    title: edits?.title ?? defaults?.title,
    body: edits?.body ?? defaults?.body,
  };
}
