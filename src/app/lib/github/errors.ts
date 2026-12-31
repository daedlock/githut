/** The HTTP status of an Octokit error, if it is one. */
export function errorStatus(error: unknown): number | undefined {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" ? status : undefined;
}

type ErrorBody = { message?: unknown; errors?: ({ message?: unknown } | string)[] };

/**
 * What went wrong, in words the user can act on. GitHub's own explanation is
 * kept for rejected writes (422, 409, 403), since it names the actual rule.
 */
export function describeError(error: unknown): string {
  const status = errorStatus(error);
  const response = (
    error as { response?: { data?: ErrorBody; headers?: Record<string, string> } } | null
  )?.response;
  const headers = response?.headers;
  if (headers?.["x-github-sso"])
    return "This organization requires single sign-on. Authorize GitHut for it on GitHub, then try again.";
  const message = typeof response?.data?.message === "string" ? response.data.message : "";
  if (status === 429 || (status === 403 && /rate limit|abuse/i.test(message)))
    return "GitHub's rate limit was reached. Wait a minute, then try again.";
  if (/OAuth App access restrictions/i.test(message))
    return "This organization hasn't approved GitHut. An owner can allow it in the organization's settings.";
  if (status === 401) return "Your GitHub sign-in expired. Sign in again to continue.";
  if (status === 404) return "GitHub can't find this, or your account can't see it.";
  if (status !== undefined && status >= 500) return "GitHub isn't responding. Try again shortly.";
  const details = (response?.data?.errors ?? [])
    .map((e) => (typeof e === "string" ? e : e.message))
    .filter((m): m is string => typeof m === "string" && m.length > 0);
  if (details.length) return details.join(". ");
  if (message) return message.replace(/\s*-?\s*https:\/\/docs\.github\.com\S*/g, "");
  if (error instanceof TypeError) return "Couldn't reach GitHub. Check your connection.";
  return error instanceof Error && error.message ? error.message : "Something went wrong.";
}
