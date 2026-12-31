import { evictETagsForRepo, getGitHubClient } from "@/app/lib/github/client";

/**
 * Run a GraphQL operation about an issue. REST writes drop the repo's cached
 * responses themselves; a GraphQL mutation has to ask for it, or the next REST
 * read answers with what the mutation just changed.
 */
export async function issueGraph<T = unknown>(
  owner: string,
  repo: string,
  query: string,
  variables: Record<string, unknown>,
): Promise<T> {
  const data = (await getGitHubClient().graphql(query, variables)) as T;
  if (query.trimStart().startsWith("mutation")) evictETagsForRepo(owner, repo);
  return data;
}

/** Close an issue as a repeat of another; GitHub also takes it without saying which. */
export function closeAsDuplicate(
  owner: string,
  repo: string,
  issueId: string,
  duplicateIssueId: string | null,
) {
  return issueGraph(
    owner,
    repo,
    `mutation($issueId: ID!, $duplicateIssueId: ID) {
      closeIssue(input: { issueId: $issueId, stateReason: DUPLICATE, duplicateIssueId: $duplicateIssueId }) {
        issue { id }
      }
    }`,
    { issueId, duplicateIssueId },
  );
}
