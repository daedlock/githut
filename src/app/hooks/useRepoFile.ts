import { queryOptions, useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { getGitHubClient } from "@/app/lib/github/client";
import {
  base64ToBytes,
  decodeFile,
  fetchBlobBytes,
  LARGE_FILE_BYTES,
  type LfsPointer,
  MAX_BLOB_BYTES,
  mimeForExtension,
  parseLfsPointer,
  type TextEncoding,
} from "@/app/lib/github/fileBytes";
import { extensionOf, isBinaryPath } from "@/app/lib/github/media";
import { useAuthStore } from "@/app/stores/auth";

const FileSchema = z.object({
  type: z.enum(["file", "symlink", "submodule"]),
  name: z.string(),
  path: z.string(),
  sha: z.string(),
  size: z.number(),
  encoding: z.string().optional(),
  content: z.string().optional(),
  target: z.string().optional(),
  submodule_git_url: z.string().nullish(),
});

export type RepoFile = {
  path: string;
  name: string;
  size: number;
  /** The text, or "" when the file isn't text (see `kind`). */
  content: string;
  /** Blob SHA. */
  sha: string;
  /**
   * `oversize` is a file too big to decode without asking; pass
   * `large: true` to load it.
   */
  kind: "text" | "binary" | "oversize" | "symlink" | "submodule";
  encoding?: TextEncoding;
  bom?: boolean;
  lfs?: LfsPointer;
  /** Where a symlink points, as written in the repository. */
  symlinkTarget?: string;
  submoduleUrl?: string;
};

// A full 40-char hex SHA pins the response to an immutable blob — safe to cache forever.
// Branch names like "main" or omitted refs can change, so they get a shorter stale window.
const SHA_REF = /^[a-f0-9]{40}$/i;

export const repoFileKey = (owner: string, repo: string, path: string, ref?: string) =>
  ["repo-file", owner, repo, path, ref ?? "default"] as const;

export const repoFileQueryOptions = (
  owner: string,
  repo: string,
  path: string,
  ref?: string,
  large = false,
) => {
  const isImmutable = !!ref && SHA_REF.test(ref);
  const key = repoFileKey(owner, repo, path, ref);
  return queryOptions({
    queryKey: large ? ([...key, "large"] as const) : key,
    staleTime: isImmutable ? Infinity : 5 * 60_000,
    gcTime: isImmutable || large ? 10 * 60_000 : undefined,
    queryFn: async ({ signal }): Promise<RepoFile> => {
      const client = getGitHubClient();
      const res = await client.request("GET /repos/{owner}/{repo}/contents/{path}", {
        owner,
        repo,
        path,
        ...(ref ? { ref } : {}),
      });
      if (Array.isArray(res.data))
        throw Object.assign(new Error("This path is a directory."), { isDirectory: true });
      const parsed = FileSchema.parse(res.data);
      const base = {
        path: parsed.path,
        name: parsed.name,
        size: parsed.size,
        sha: parsed.sha,
        content: "",
      };
      if (parsed.type === "symlink")
        return { ...base, kind: "symlink", symlinkTarget: parsed.target ?? "" };
      if (parsed.type === "submodule")
        return { ...base, kind: "submodule", submoduleUrl: parsed.submodule_git_url ?? undefined };

      const inline = parsed.encoding === "base64" ? base64ToBytes(parsed.content ?? "") : null;
      // GitHub leaves the content out past 1 MB (encoding "none").
      if (!inline && parsed.size > 0) {
        if (isBinaryPath(path)) return { ...base, kind: "binary" };
        if (parsed.size > MAX_BLOB_BYTES || (parsed.size > LARGE_FILE_BYTES && !large))
          return { ...base, kind: "oversize" };
      }
      const bytes = inline ?? (await fetchBlobBytes(owner, repo, parsed.sha, signal));
      const decoded = decodeFile(bytes);
      if (decoded.binary) return { ...base, kind: "binary" };
      return {
        ...base,
        kind: "text",
        content: decoded.text,
        encoding: decoded.encoding,
        bom: decoded.bom,
        lfs: parseLfsPointer(decoded.text) ?? undefined,
      };
    },
  });
};

export function useRepoFile(
  owner: string,
  repo: string,
  path: string,
  ref?: string,
  options?: { enabled?: boolean; large?: boolean },
) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    ...repoFileQueryOptions(owner, repo, path, ref, options?.large),
    enabled: !!token && !!owner && !!repo && !!path && (options?.enabled ?? true),
  });
}

/**
 * A blob to show in an image, player or PDF frame, or to save. Media elements
 * can't send the token, so the bytes are fetched here and handed over as an
 * object URL (`useObjectUrl`). Kept only briefly: these can be big.
 */
export function useRepoBlob(
  owner: string,
  repo: string,
  file: Pick<RepoFile, "sha" | "path"> | undefined,
  options?: { enabled?: boolean },
) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    queryKey: ["repo-blob", owner, repo, file?.sha, extensionOf(file?.path ?? "")],
    enabled: !!token && !!file && (options?.enabled ?? true),
    staleTime: Infinity,
    gcTime: 60_000,
    queryFn: async ({ signal }) =>
      new Blob([await fetchBlobBytes(owner, repo, file!.sha, signal)], {
        type: mimeForExtension(extensionOf(file!.path)),
      }),
  });
}
