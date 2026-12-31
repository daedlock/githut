import { createContext, useContext } from "react";
import type { DiffHunk } from "@/app/components/code/parseDiff";
import { parseUnifiedDiff } from "@/app/components/code/parseDiff";
import type { PrFile, PullRequest } from "@/app/features/pulls/schemas";
import { commentableLines, type ReviewThread } from "./threads";

/** What every comment box, thread and suggestion on the diff page works from. */
export type ReviewPage = {
  owner: string;
  repo: string;
  number: number;
  pr: PullRequest;
  me: { login: string; avatar_url?: string } | undefined;
  /** The pull request is open, so threads take suggestions and new comments. */
  open: boolean;
  /** The diff on screen takes new comments. */
  commenting: boolean;
  threads: ReadonlyMap<string, ReviewThread[]>;
  /** Which sides of the diff on screen number their lines like the full diff. */
  sides: { LEFT: boolean; RIGHT: boolean };
  /** A file of the full pull request diff. */
  file: (path: string) => PrFile | undefined;
};

const Context = createContext<ReviewPage | null>(null);
export const ReviewPageProvider = Context.Provider;

export function useReviewPage(): ReviewPage {
  const page = useContext(Context);
  if (!page) throw new Error("useReviewPage outside the diff page");
  return page;
}

type Parsed = { hunks: DiffHunk[]; lines: Map<string, number> };
const parsed = new WeakMap<PrFile, Parsed>();
const NONE: Parsed = { hunks: [], lines: new Map() };

/** The hunks of a file and the lines GitHub takes comments on, parsed once. */
export function fileLines(file: PrFile | undefined): Parsed {
  if (!file?.patch) return NONE;
  let entry = parsed.get(file);
  if (!entry) {
    const hunks = parseUnifiedDiff(file.patch);
    entry = { hunks, lines: commentableLines(hunks) };
    parsed.set(file, entry);
  }
  return entry;
}
