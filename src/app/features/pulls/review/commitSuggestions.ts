import { useMutation, useQueryClient } from "@tanstack/react-query";
import { catchUpPr, pullsKeys } from "@/app/features/pulls/hooks";
import type { PullRequest } from "@/app/features/pulls/schemas";
import { repoFileQueryOptions } from "@/app/hooks/useRepoFile";
import { evictETagsForRepo, getGitHubClient } from "@/app/lib/github/client";
import { bytesToBase64 } from "@/app/lib/github/fileBytes";
import { applySuggestions, type SuggestionEdit } from "./suggestions";

export type Suggestion = SuggestionEdit & {
  /** Comment id plus its place in the comment: one per block. */
  id: string;
  path: string;
  author: string | null;
  /** The head commit the lines were read from. */
  headSha: string;
};

/** A refusal in words for the user, as opposed to a request that failed. */
export class SuggestionError extends Error {}

const REFUSED = {
  overlap: "Two of these suggestions change the same lines. Take one of them out.",
  "out-of-range": "The file no longer has the lines this suggestion replaces.",
  "no-change": "The file already says this, so there is nothing to commit.",
} as const;

/** The new contents for every file the suggestions touch. */
export function buildFileEdits(
  suggestions: Suggestion[],
  files: Map<string, string>,
): { path: string; text: string }[] {
  const byPath = new Map<string, Suggestion[]>();
  for (const s of suggestions) byPath.set(s.path, [...(byPath.get(s.path) ?? []), s]);
  return [...byPath].map(([path, edits]) => {
    const text = files.get(path);
    if (text === undefined) throw new SuggestionError(`${path} can't be read as text.`);
    const result = applySuggestions(text, edits);
    if (!result.ok) throw new SuggestionError(`${path}: ${REFUSED[result.reason]}`);
    return { path, text: result.text };
  });
}

/**
 * Commit suggestions to the head branch in one commit. `expectedHeadOid` makes
 * GitHub refuse if anyone pushed since the lines were read, so a suggestion
 * never lands on the wrong code.
 */
export function useCommitSuggestions(owner: string, repo: string, pr: PullRequest | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      suggestions,
      headline,
      body,
    }: {
      suggestions: Suggestion[];
      headline: string;
      body: string;
    }) => {
      if (!pr?.head.repo) throw new SuggestionError("The branch's repository was deleted.");
      const headSha = pr.head.sha;
      if (suggestions.some((s) => s.headSha !== headSha))
        throw new SuggestionError("The branch has new commits. Check the suggestion again first.");
      const texts = new Map<string, string>();
      for (const path of new Set(suggestions.map((s) => s.path))) {
        const file = await queryClient.fetchQuery(
          repoFileQueryOptions(owner, repo, path, headSha, true),
        );
        if (file.kind !== "text" || file.encoding !== "utf-8")
          throw new SuggestionError(`${path} isn't UTF-8 text, so it can't be edited here.`);
        if (file.lfs)
          throw new SuggestionError(`${path} is stored in Git LFS, so it can't be edited here.`);
        // The decoder drops the byte order mark; a commit must not.
        texts.set(path, (file.bom ? "\uFEFF" : "") + file.content);
      }
      const additions = buildFileEdits(suggestions, texts).map((f) => ({
        path: f.path,
        contents: bytesToBase64(new TextEncoder().encode(f.text)),
      }));
      await getGitHubClient().graphql(
        `mutation($input: CreateCommitOnBranchInput!) {
          createCommitOnBranch(input: $input) { commit { oid } }
        }`,
        {
          input: {
            branch: {
              repositoryNameWithOwner: pr.head.repo.full_name,
              branchName: pr.head.ref,
            },
            message: { headline, body: body || undefined },
            fileChanges: { additions },
            expectedHeadOid: headSha,
          },
        },
      );
    },
    onSuccess: async () => {
      const number = pr!.number;
      evictETagsForRepo(owner, repo);
      await Promise.all(
        [
          pullsKeys.detail(owner, repo, number),
          pullsKeys.files(owner, repo, number),
          pullsKeys.commits(owner, repo, number),
          pullsKeys.timeline(owner, repo, number),
          pullsKeys.reviewComments(owner, repo, number),
          pullsKeys.threadResolution(owner, repo, number),
          pullsKeys.mergeStatus(owner, repo, number),
        ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      );
      catchUpPr(queryClient, owner, repo, number);
    },
  });
}

/** GitHub's default message, with the reviewers credited as co-authors. */
export function suggestionMessage(suggestions: Suggestion[], me: string | undefined) {
  const authors = [...new Set(suggestions.map((s) => s.author))].filter(
    (login): login is string => !!login && login !== me,
  );
  return {
    headline:
      suggestions.length === 1
        ? "Apply suggestion from code review"
        : `Apply ${suggestions.length} suggestions from code review`,
    body: authors.map((l) => `Co-authored-by: ${l} <${l}@users.noreply.github.com>`).join("\n"),
  };
}
