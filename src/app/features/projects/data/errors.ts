import { describeError } from "@/app/lib/github/errors";

type GraphQlErrors = { errors?: { message?: string; type?: string }[] };

/**
 * Why a Projects request failed. GraphQL failures arrive as a list with their
 * own types and a preamble in `message`; everything else is describeError's.
 */
export function explain(error: unknown): string {
  const errors = (error as GraphQlErrors | null)?.errors;
  if (!Array.isArray(errors) || !errors.length) return describeError(error);
  if (errors.some((e) => e.type === "INSUFFICIENT_SCOPES"))
    return "GitHut isn't allowed to change projects. Sign in again to grant it.";
  if (errors.some((e) => e.type === "FORBIDDEN")) return "You don't have permission to do this.";
  if (errors.some((e) => e.type === "NOT_FOUND"))
    return "GitHub can't find this, or your account can't see it.";
  if (errors.some((e) => e.type === "RATE_LIMITED"))
    return "GitHub's rate limit was reached. Wait a minute, then try again.";
  const text = errors.map((e) => e.message?.trim()).filter(Boolean);
  return text.length ? `${text.join(". ").replace(/\.$/, "")}.` : describeError(error);
}

/** "Couldn't move the item. You don't have permission to do this." */
export const errorText = (error: unknown, what: string) => `${what}. ${explain(error)}`;
