import { errorStatus } from "@/app/lib/github/errors";

/** An organization that turned the request away, and where to fix it on GitHub. */
export type OrgAccessIssue = {
  /** `sso`: the token needs a single sign-on. `restricted`: the org hasn't approved GitHut. */
  kind: "sso" | "restricted";
  org: string | null;
  /** GitHub's own page for it, when it names one. */
  url: string | null;
};

type ErrorLike = {
  message?: unknown;
  headers?: Record<string, unknown>;
  response?: { headers?: Record<string, unknown>; data?: { message?: unknown } };
} | null;

/** Reads the refusal out of a REST or GraphQL error; null for any other failure. */
export function orgAccessIssue(error: unknown): OrgAccessIssue | null {
  const err = error as ErrorLike;
  const header = (err?.response?.headers ?? err?.headers)?.["x-github-sso"];
  if (typeof header === "string" && header.startsWith("required")) {
    const url = authorizeUrl(header);
    return { kind: "sso", org: url ? orgOf(url) : null, url };
  }
  const status = errorStatus(error);
  if (status !== undefined && status !== 403) return null;
  const message = String(err?.response?.data?.message ?? err?.message ?? "");
  if (/OAuth App access restrictions/i.test(message)) {
    const org = /the `?([\w-]+)`? organization/i.exec(message)?.[1] ?? null;
    return { kind: "restricted", org, url: null };
  }
  if (/SAML enforcement/i.test(message)) return { kind: "sso", org: null, url: null };
  return null;
}

/** Only ever a github.com link, whatever the header holds. */
function authorizeUrl(header: string): string | null {
  const raw = /url=(\S+?)(?:;|$)/.exec(header)?.[1];
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && url.hostname === "github.com" ? url.href : null;
  } catch {
    return null;
  }
}

function orgOf(url: string): string | null {
  return /^\/orgs\/([^/]+)\/sso/.exec(new URL(url).pathname)?.[1] ?? null;
}
