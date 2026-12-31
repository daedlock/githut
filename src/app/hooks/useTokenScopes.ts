import { useQuery } from "@tanstack/react-query";
import { getGitHubClient } from "@/app/lib/github/client";
import { useAuthStore } from "@/app/stores/auth";

/** GitHub names a token's scopes on every answer, except for tokens that have none to name. */
export function parseScopes(header: unknown): string[] | null {
  if (typeof header !== "string") return null;
  return header
    .split(",")
    .map((scope) => scope.trim())
    .filter(Boolean);
}

/** The files GitHub Actions runs. Changing them takes the `workflow` scope. */
export function isWorkflowPath(path: string): boolean {
  return path.trim().startsWith(".github/workflows/");
}

/** The first of `paths` this token can't change, when that much is known. */
export function lockedWorkflow(paths: string[], scopes: string[] | null | undefined) {
  if (!scopes || scopes.includes("workflow")) return undefined;
  return paths.find(isWorkflowPath);
}

/** A workflow file among `paths` that GitHub would refuse to let this sign-in change. */
export function useLockedWorkflow(paths: string[]): string | undefined {
  const accountId = useAuthStore((s) => s.accountId);
  const scopes = useQuery({
    queryKey: ["token-scopes", accountId],
    enabled: !!accountId && paths.some(isWorkflowPath),
    staleTime: 60_000,
    queryFn: async () =>
      parseScopes((await getGitHubClient().request("GET /user")).headers["x-oauth-scopes"]),
  });
  return lockedWorkflow(paths, scopes.data);
}
