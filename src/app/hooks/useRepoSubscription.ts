import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { evictETagsForRepo, getGitHubClient } from "@/app/lib/github/client";
import { describeError, errorStatus } from "@/app/lib/github/errors";
import { useAuthStore } from "@/app/stores/auth";

/** `participating` is GitHub's default: only what you take part in or are mentioned in. */
export type WatchLevel = "participating" | "all" | "ignore";

export function useWatchLevel(owner: string, repo: string) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    queryKey: ["repo-subscription", owner, repo],
    enabled: !!token,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<WatchLevel> => {
      try {
        const res = await getGitHubClient().request("GET /repos/{owner}/{repo}/subscription", {
          owner,
          repo,
        });
        return res.data.ignored ? "ignore" : res.data.subscribed ? "all" : "participating";
      } catch (error) {
        if (errorStatus(error) === 404) return "participating";
        throw error;
      }
    },
  });
}

export function useSetWatchLevel(owner: string, repo: string) {
  const client = useQueryClient();
  const queryKey = ["repo-subscription", owner, repo];
  return useMutation({
    mutationFn: async (level: WatchLevel) => {
      const github = getGitHubClient();
      if (level === "participating")
        await github.request("DELETE /repos/{owner}/{repo}/subscription", { owner, repo });
      else
        await github.request("PUT /repos/{owner}/{repo}/subscription", {
          owner,
          repo,
          subscribed: level === "all",
          ignored: level === "ignore",
        });
    },
    onMutate: async (level) => {
      await client.cancelQueries({ queryKey });
      const previous = client.getQueryData<WatchLevel>(queryKey);
      client.setQueryData(queryKey, level);
      return { previous };
    },
    onError: (error, _level, context) => {
      client.setQueryData(queryKey, context?.previous);
      toast.error("Couldn't change what you're notified about", {
        description: describeError(error),
      });
    },
    onSettled: () => {
      evictETagsForRepo(owner, repo);
      void client.invalidateQueries({ queryKey });
    },
  });
}
