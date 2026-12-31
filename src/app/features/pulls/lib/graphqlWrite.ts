import { getGitHubClient } from "@/app/lib/github/client";

/**
 * Runs a mutation and rethrows GitHub's own explanation. Octokit wraps it in
 * "Request failed due to following response errors", which says nothing.
 */
export async function graphqlWrite<T = unknown>(
  query: string,
  variables: Record<string, unknown>,
): Promise<T> {
  try {
    return await getGitHubClient().graphql<T>(query, variables);
  } catch (error) {
    throw unwrapGraphqlError(error);
  }
}

export function unwrapGraphqlError(error: unknown): unknown {
  const errors = (error as { errors?: { message?: unknown }[] } | null)?.errors;
  const messages = (Array.isArray(errors) ? errors : [])
    .map((e) => e.message)
    .filter((m): m is string => typeof m === "string" && m.length > 0);
  return messages.length ? new Error(messages.join(". "), { cause: error }) : error;
}
