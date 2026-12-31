import { useQuery } from "@tanstack/react-query";
import { type PrUiState, toUiState } from "@/app/features/pulls/lib/prStatus";
import { useBrowserOnline } from "@/app/lib/connectivity";
import { getGitHubClient } from "@/app/lib/github/client";
import { useAuthStore } from "@/app/stores/auth";
import { type Notification, notificationNumber, notificationReleaseId } from "./api";

// ─── Subject states ────────────────────────────────────────────────────────
//
// A notification says what kind of thing it's about but not whether that
// thing is still open. Rows ask one by one; asks from the same frame go out
// as a single GraphQL query. A row whose answer fails keeps its plain icon.

export type SubjectInfo =
  | { kind: "pull"; state: PrUiState }
  | { kind: "issue"; state: "open" | "closed"; reason: string | null }
  | { kind: "discussion"; state: "open" | "answered" | "closed" }
  | { kind: "release"; tag: string };

type Ask = { repo: string; number: number; kind: "item" | "discussion" };
type Waiting = Ask & {
  resolve: (info: SubjectInfo | null) => void;
  reject: (error: unknown) => void;
};

const BATCH_SIZE = 30;
let waiting: Waiting[] = [];

export function subjectsQuery(asks: Ask[]): {
  query: string;
  variables: Record<string, string | number>;
} {
  const variables: Record<string, string | number> = {};
  const declared: string[] = [];
  const fields = asks.map((ask, i) => {
    const [owner, name] = ask.repo.split("/") as [string, string];
    variables[`o${i}`] = owner;
    variables[`r${i}`] = name;
    variables[`n${i}`] = ask.number;
    declared.push(`$o${i}: String!`, `$r${i}: String!`, `$n${i}: Int!`);
    const field =
      ask.kind === "discussion"
        ? `discussion(number: $n${i}) { __typename closed isAnswered }`
        : `issueOrPullRequest(number: $n${i}) { __typename ... on Issue { state stateReason } ... on PullRequest { state isDraft } }`;
    return `s${i}: repository(owner: $o${i}, name: $r${i}) { item: ${field} }`;
  });
  return {
    query: `query InboxSubjects(${declared.join(", ")}) { ${fields.join("\n")} }`,
    variables,
  };
}

export function parseSubject(item: unknown): SubjectInfo | null {
  if (!item || typeof item !== "object") return null;
  const node = item as Record<string, unknown>;
  if (node.__typename === "PullRequest")
    return {
      kind: "pull",
      state: toUiState({
        state: node.state === "OPEN" ? "open" : "closed",
        draft: node.isDraft === true,
        merged: node.state === "MERGED",
      }),
    };
  if (node.__typename === "Issue")
    return {
      kind: "issue",
      state: node.state === "OPEN" ? "open" : "closed",
      reason: typeof node.stateReason === "string" ? node.stateReason : null,
    };
  if (node.__typename === "Discussion")
    return {
      kind: "discussion",
      state: node.isAnswered ? "answered" : node.closed ? "closed" : "open",
    };
  return null;
}

async function send(batch: Waiting[]) {
  try {
    // request() keeps the partial data GraphQL returns beside its errors, so
    // one repo you lost access to doesn't blank the other rows.
    const response = await getGitHubClient().request("POST /graphql", subjectsQuery(batch));
    const data = response.data?.data as Record<string, { item?: unknown } | null> | undefined;
    if (!data) throw new Error("GitHub returned no data");
    batch.forEach((ask, i) => {
      ask.resolve(parseSubject(data[`s${i}`]?.item));
    });
  } catch (error) {
    for (const ask of batch) ask.reject(error);
  }
}

function askSubject(ask: Ask): Promise<SubjectInfo | null> {
  return new Promise((resolve, reject) => {
    if (!waiting.length)
      setTimeout(() => {
        const all = waiting;
        waiting = [];
        for (let i = 0; i < all.length; i += BATCH_SIZE) void send(all.slice(i, i + BATCH_SIZE));
      }, 20);
    waiting.push({ ...ask, resolve, reject });
  });
}

async function fetchSubject(item: Notification): Promise<SubjectInfo | null> {
  const repo = item.repository.full_name;
  const release = notificationReleaseId(item);
  if (release) {
    const { data } = await getGitHubClient().request(`GET /repos/${repo}/releases/${release}`);
    return typeof data?.tag_name === "string" ? { kind: "release", tag: data.tag_name } : null;
  }
  const number = notificationNumber(item);
  if (number == null) return null;
  return askSubject({
    repo,
    number,
    kind: item.subject.type === "Discussion" ? "discussion" : "item",
  });
}

/** What the thread's subject looks like now, or undefined until known. */
export function useSubjectInfo(item: Notification): SubjectInfo | null | undefined {
  const token = useAuthStore((state) => !!state.token);
  const online = useBrowserOnline();
  return useQuery({
    queryKey: ["notifications", "subject", item.subject.url, item.updated_at],
    queryFn: () => fetchSubject(item),
    enabled:
      token && online && (notificationNumber(item) != null || notificationReleaseId(item) != null),
    staleTime: 5 * 60_000,
    retry: false,
  }).data;
}
