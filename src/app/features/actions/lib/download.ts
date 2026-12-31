import { toast } from "sonner";
import { saveBlob } from "@/app/hooks/useObjectUrl";
import { describeError } from "@/app/lib/github/errors";
import { useAuthStore } from "@/app/stores/auth";
import type { Artifact, WorkflowRun } from "../schemas";

/** The server can't fetch it for us, so only GitHub's own page can. */
class NoProxyError extends Error {}

/**
 * GitHub hands archives out from a storage host the page may not call, so they
 * come through our own server. Where that route is missing, the app's HTML or a
 * 404 without a reason comes back instead of a file.
 */
export async function fetchArchive(owner: string, repo: string, path: string): Promise<Blob> {
  const token = useAuthStore.getState().token;
  if (!token) throw new Error("Sign in to download this.");
  const query = new URLSearchParams({ owner, repo });
  const res = await fetch(`/api/actions/${path}?${query}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const type = res.headers.get("Content-Type") ?? "";
  if (res.ok && !type.includes("text/html")) return res.blob();
  if (res.status === 410) throw new Error("It has expired, so GitHub no longer has it.");
  if (res.ok || res.status === 404 || res.status >= 500) throw new NoProxyError();
  throw Object.assign(new Error(`GitHub answered ${res.status}.`), { status: res.status });
}

async function download(
  owner: string,
  repo: string,
  { path, name, what, githubUrl }: Record<"path" | "name" | "what" | "githubUrl", string>,
) {
  try {
    saveBlob(await fetchArchive(owner, repo, path), name);
  } catch (error) {
    // The browser blocks a tab opened this long after the click: ask for one.
    toast.error(`Couldn't download ${what} here`, {
      description:
        error instanceof NoProxyError ? "You can download it from GitHub." : describeError(error),
      action: {
        label: "Open GitHub",
        onClick: () => window.open(githubUrl, "_blank", "noopener,noreferrer"),
      },
    });
  }
}

export const downloadArtifact = (owner: string, repo: string, artifact: Artifact, runUrl: string) =>
  download(owner, repo, {
    path: `artifacts/${artifact.id}/zip`,
    name: `${artifact.name}.zip`,
    what: artifact.name,
    githubUrl: `${runUrl}/artifacts/${artifact.id}`,
  });

export const downloadRunLogs = (owner: string, repo: string, run: WorkflowRun) =>
  download(owner, repo, {
    path: `runs/${run.id}/attempts/${run.run_attempt}/logs`,
    name: `logs-${run.run_number}-attempt-${run.run_attempt}.zip`,
    what: "the logs",
    githubUrl: run.html_url,
  });

export function downloadText(text: string, name: string) {
  saveBlob(new Blob([text], { type: "text/plain;charset=utf-8" }), name);
}
