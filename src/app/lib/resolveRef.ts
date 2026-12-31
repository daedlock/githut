import type { QueryClient } from "@tanstack/react-query";
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { type RepoBranch, repoBranchesQueryOptions } from "@/app/hooks/useRepoBranches";
import { getGitHubClient } from "@/app/lib/github/client";
import { errorStatus } from "@/app/lib/github/errors";
import { splitKnownRef } from "@/app/lib/githubUrl";

const RefList = z.array(z.object({ ref: z.string() }));

/** Branches or tags whose name starts with the URL's first segment. */
async function matchingRefs(owner: string, repo: string, kind: "heads" | "tags", prefix: string) {
  try {
    const res = await getGitHubClient().request(
      "GET /repos/{owner}/{repo}/git/matching-refs/{ref}",
      { owner, repo, ref: `${kind}/${prefix}` },
    );
    return RefList.parse(res.data).map((r) => r.ref.replace(/^refs\/(?:heads|tags)\//, ""));
  } catch (error) {
    // An empty repository has no refs to match.
    if (errorStatus(error) === 409) return [];
    throw error;
  }
}

/** Where the ref ends and the path starts in a `/blob/<ref>/<path>` tail. */
export async function resolveRef(
  client: QueryClient,
  owner: string,
  repo: string,
  tail: string[],
): Promise<{ ref: string; path: string }> {
  const [first = "HEAD", ...rest] = tail;
  // Branches already loaded answer the common case without a request.
  const cached = client.getQueryData<RepoBranch[]>(repoBranchesQueryOptions(owner, repo).queryKey);
  const known =
    cached &&
    splitKnownRef(
      tail,
      cached.map((b) => b.name),
    );
  if (known) return known;
  const [heads, tags] = await Promise.all([
    matchingRefs(owner, repo, "heads", first),
    matchingRefs(owner, repo, "tags", first),
  ]);
  // Neither a branch nor a tag: a short commit SHA, or a ref that is gone. The
  // code page says so when it can't load it.
  return splitKnownRef(tail, [...heads, ...tags]) ?? { ref: first, path: rest.join("/") };
}

export const resolveRefQueryOptions = (
  client: QueryClient,
  owner: string,
  repo: string,
  tail: string,
) =>
  queryOptions({
    queryKey: ["resolve-ref", owner, repo, tail] as const,
    staleTime: 5 * 60_000,
    queryFn: () => resolveRef(client, owner, repo, tail.split("/").filter(Boolean)),
  });
