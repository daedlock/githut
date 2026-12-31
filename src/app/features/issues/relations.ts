import { useQuery } from "@tanstack/react-query";
import { useDebouncedValue } from "@/app/hooks/useDebouncedValue";
import { useAuthStore } from "@/app/stores/auth";
import { issueGraph } from "./graph";

// Other issues and pull requests an issue points at: parents, sub-issues,
// blockers, duplicates, references.

export type RelatedItem = {
  kind: "issue" | "pull";
  id: string;
  number: number;
  title: string;
  state: "OPEN" | "CLOSED" | "MERGED";
  stateReason: string | null;
  isDraft: boolean;
  url: string;
  /** "owner/name" */
  repository: string;
};

export const ISSUE_REF = `__typename id number title state stateReason url repository { nameWithOwner }`;
export const PULL_REF = `__typename id number title state isDraft url repository { nameWithOwner }`;

export type RawRelated = {
  __typename: string;
  id: string;
  number: number;
  title: string;
  state: RelatedItem["state"];
  stateReason?: string | null;
  isDraft?: boolean;
  url: string;
  repository: { nameWithOwner: string };
};

/** Null for what the viewer can't see: GitHub leaves those out. */
export function toRelated(raw: Partial<RawRelated> | null | undefined): RelatedItem | null {
  if (!raw?.id || !raw.number || !raw.repository) return null;
  return {
    kind: raw.__typename === "PullRequest" ? "pull" : "issue",
    id: raw.id,
    number: raw.number,
    title: raw.title ?? "",
    state: raw.state ?? "OPEN",
    stateReason: raw.stateReason ?? null,
    isDraft: !!raw.isDraft,
    url: raw.url ?? "",
    repository: raw.repository.nameWithOwner,
  };
}

export function splitRepository(nameWithOwner: string): { owner: string; repo: string } {
  const [owner = "", repo = ""] = nameWithOwner.split("/");
  return { owner, repo };
}

/** "#12" here, "owner/name#12" for another repository. */
export function relatedLabel(item: RelatedItem, owner: string, repo: string): string {
  return item.repository.toLowerCase() === `${owner}/${repo}`.toLowerCase()
    ? `#${item.number}`
    : `${item.repository}#${item.number}`;
}

export type IssueReference = { owner: string; repo: string; number: number };

/** Read "12", "#12", "owner/name#12" or an issue's address. */
export function parseIssueReference(
  text: string,
  owner: string,
  repo: string,
): IssueReference | null {
  const value = text.trim();
  const here = value.match(/^#?(\d+)$/);
  if (here) return { owner, repo, number: Number(here[1]) };
  const elsewhere =
    value.match(/^([\w.-]+)\/([\w.-]+)#(\d+)$/) ??
    value.match(/^https?:\/\/[^/]+\/([\w.-]+)\/([\w.-]+)\/issues\/(\d+)(?:[?#].*)?$/);
  if (!elsewhere) return null;
  return { owner: elsewhere[1]!, repo: elsewhere[2]!, number: Number(elsewhere[3]) };
}

/**
 * What a search box may offer. Nothing while an answer for other text is all
 * there is: Enter would pick an issue the text doesn't name.
 */
export function searchResults(
  text: string,
  searched: string,
  query: { data?: RelatedItem[]; error: unknown; isLoading: boolean; isPlaceholderData: boolean },
): { results: RelatedItem[]; isSearching: boolean; error: unknown } {
  const isSearching = text.trim() !== searched || query.isLoading || query.isPlaceholderData;
  return {
    results: isSearching ? NO_RESULTS : (query.data ?? NO_RESULTS),
    isSearching,
    error: isSearching ? null : query.error,
  };
}
const NO_RESULTS: RelatedItem[] = [];

/** Issues to relate to: the recently updated ones, then whatever is typed. */
export function useRelatedIssueSearch(owner: string, repo: string, text: string, enabled: boolean) {
  const token = useAuthStore((s) => s.token);
  const typed = useDebouncedValue(text.trim(), 250);
  const query = useQuery({
    queryKey: ["repo-related-issues", owner, repo, typed],
    enabled: enabled && !!token,
    staleTime: 60_000,
    queryFn: async (): Promise<RelatedItem[]> => {
      const reference = parseIssueReference(typed, owner, repo);
      if (reference) {
        const data = await issueGraph<{
          repository: { issueOrPullRequest: Partial<RawRelated> | null } | null;
        }>(
          owner,
          repo,
          `query($owner: String!, $repo: String!, $number: Int!) {
            repository(owner: $owner, name: $repo) {
              issueOrPullRequest(number: $number) { ... on Issue { ${ISSUE_REF} } }
            }
          }`,
          reference,
        ).catch(() => null); // No such issue is an empty result, not a failure.
        const found = toRelated(data?.repository?.issueOrPullRequest);
        return found ? [found] : [];
      }
      const data = await issueGraph<{ search: { nodes: Partial<RawRelated>[] } }>(
        owner,
        repo,
        `query($q: String!) {
          search(type: ISSUE, first: 25, query: $q) { nodes { ... on Issue { ${ISSUE_REF} } } }
        }`,
        { q: `repo:${owner}/${repo} is:issue sort:updated-desc ${typed}`.trim() },
      );
      return data.search.nodes.flatMap((node) => toRelated(node) ?? []);
    },
  });
  return searchResults(text, typed, query);
}
