import { getGitHubClient } from "./client";
import { errorStatus } from "./errors";

/** Names a renamed repository answers to in search, learned the first time search rejects it. */
const canonicalNames = new Map<string, string>();

/**
 * One issue or pull request search in a repository. REST paths follow a
 * repository's redirect after a rename, but search rejects the old name, so ask
 * what it is called now and retry.
 */
export async function searchRepoIssues(
  owner: string,
  repo: string,
  buildQuery: (fullName: string) => string,
  params: {
    sort?: "created" | "updated" | "comments" | "reactions";
    order?: "asc" | "desc";
    per_page: number;
    page: number;
  },
): Promise<unknown> {
  const client = getGitHubClient();
  const asked = `${owner}/${repo}`;
  const run = async (name: string): Promise<unknown> =>
    (
      await client.request("GET /search/issues", {
        q: buildQuery(name),
        ...params,
        advanced_search: "true",
      })
    ).data;
  const known = canonicalNames.get(asked);
  if (known) return run(known);
  try {
    return await run(asked);
  } catch (error) {
    if (errorStatus(error) !== 422) throw error;
    const { data } = await client.request("GET /repos/{owner}/{repo}", { owner, repo });
    const name = (data as { full_name: string }).full_name;
    if (name.toLowerCase() === asked.toLowerCase()) throw error;
    const found = await run(name);
    canonicalNames.set(asked, name);
    return found;
  }
}
