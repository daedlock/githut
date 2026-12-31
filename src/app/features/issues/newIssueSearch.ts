import { z } from "zod";

const text = z.union([z.string(), z.number(), z.boolean()]).transform(String);

/**
 * The new issue page's URL. The same names GitHub uses, so its "new issue"
 * links work here; labels and assignees are comma-separated.
 * Other names are kept: a link can fill in a form's fields by their ids.
 */
export const newIssueSearchSchema = z.looseObject({
  /** A template's file name, or "blank" for no template. */
  template: text.optional().catch(undefined),
  title: text.optional().catch(undefined),
  body: text.optional().catch(undefined),
  labels: text.optional().catch(undefined),
  assignees: text.optional().catch(undefined),
  milestone: text.optional().catch(undefined),
  type: text.optional().catch(undefined),
  /** Create the issue as a sub-issue of this one. */
  parent: z.coerce.number().int().positive().optional().catch(undefined),
});
export type NewIssueSearch = z.input<typeof newIssueSearchSchema> &
  z.output<typeof newIssueSearchSchema>;
