import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { prFilesQueryOptions } from "@/app/features/pulls/hooks";
import {
  type PendingComment,
  type PendingPatch,
  usePendingComments,
  useReviewStore,
} from "@/app/features/pulls/stores/review";
import { repoFileQueryOptions } from "@/app/hooks/useRepoFile";
import { errorStatus } from "@/app/lib/github/errors";
import { fileLines } from "./context";
import { mergeBaseQueryOptions } from "./data";
import { outOfDate, remapPending } from "./pending";

/**
 * Carry pending comments to the new head after a push, or to a new base. While
 * this runs or has failed, their line numbers are wrong, so the review must not
 * be submitted.
 */
export function useRemapPending(
  owner: string,
  repo: string,
  number: number,
  headSha: string,
  baseSha: string,
) {
  const queryClient = useQueryClient();
  const pending = usePendingComments(owner, repo, number);
  const old = outOfDate(pending, headSha, baseSha);
  const query = useQuery({
    queryKey: [
      "pulls",
      "remap-pending",
      owner,
      repo,
      number,
      headSha,
      baseSha,
      old.map((c) => c.id),
    ],
    enabled: old.length > 0,
    retry: 1,
    gcTime: 0,
    queryFn: async () => {
      // The file list cached from before the push still has the old lines.
      const files = await queryClient.fetchQuery({
        ...prFilesQueryOptions(owner, repo, number),
        staleTime: 0,
      });
      const byPath = new Map(files.map((f) => [f.filename, f]));
      const text = async (path: string, ref: string) => {
        try {
          const file = await queryClient.fetchQuery(repoFileQueryOptions(owner, repo, path, ref));
          return file.kind === "text" ? file.content : null;
        } catch (error) {
          // Deleted since, or a commit a force push threw away.
          if (errorStatus(error) === 404) return null;
          throw error;
        }
      };
      const mergeBase = async (base: string, head: string) => {
        try {
          return await queryClient.fetchQuery(mergeBaseQueryOptions(owner, repo, base, head));
        } catch (error) {
          if (errorStatus(error) === 404) return null;
          throw error;
        }
      };
      /** The file on the old side then and now, or undefined if that side is the same. */
      const oldSide = async (c: PendingComment, commitId: string) => {
        if (c.subjectType === "file" || (c.side !== "LEFT" && c.startSide !== "LEFT")) return;
        const [from, to] = await Promise.all([
          mergeBase(c.baseSha ?? baseSha, commitId),
          mergeBase(baseSha, headSha),
        ]);
        if (from && from === to) return;
        const path = byPath.get(c.path)?.previous_filename ?? c.path;
        const [oldText, newText] = await Promise.all([
          from ? text(path, from) : null,
          to ? text(path, to) : null,
        ]);
        return { oldText, newText };
      };
      const move = async (c: PendingComment): Promise<PendingPatch> => {
        // From before comments recorded their commit: as good as current.
        if (!c.commitId) return { commitId: headSha, baseSha };
        const [before, after, base] = await Promise.all([
          text(c.path, c.commitId),
          text(c.path, headSha),
          oldSide(c, c.commitId),
        ]);
        const { lines } = fileLines(byPath.get(c.path));
        const patch = remapPending(c, headSha, before, after, lines, base);
        return patch.stale ? patch : { ...patch, baseSha };
      };
      const patches = new Map<number, PendingPatch>();
      await Promise.all(old.map(async (c) => patches.set(c.id, await move(c))));
      useReviewStore.getState().patchPending(owner, repo, number, patches);
      const moved = old.filter((c) => c.commitId).length;
      const pushed = old.some((c) => c.commitId !== headSha);
      const stale = [...patches.values()].filter((p) => p.stale).length;
      if (moved > 0)
        toast.info(pushed ? "The branch has new commits" : "The base branch changed", {
          description:
            stale > 0
              ? `${stale} of your ${moved} pending ${moved === 1 ? "comment is" : "comments are"} on lines that changed. Find ${stale === 1 ? "it" : "them"} at the top of the file.`
              : `Your pending ${moved === 1 ? "comment was" : "comments were"} moved to the new lines.`,
        });
      return true;
    },
  });
  return {
    /** Line numbers still belong to an older commit. */
    behind: old.length > 0,
    error: query.isError && !query.isFetching ? query.error : null,
    retry: query.refetch,
  };
}
