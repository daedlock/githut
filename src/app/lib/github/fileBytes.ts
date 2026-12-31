import { getGitHubClient } from "@/app/lib/github/client";

/** Above this a file is not shown until asked: decoding it can stall a slow machine. */
export const LARGE_FILE_BYTES = 25 * 1024 * 1024;

/** GitHub's blob API stops here; bigger files only exist through LFS. */
export const MAX_BLOB_BYTES = 100 * 1024 * 1024;

export type TextEncoding = "utf-8" | "utf-16le" | "utf-16be" | "windows-1252";

export type DecodedFile =
  | { binary: true }
  | { binary: false; text: string; encoding: TextEncoding; bom: boolean };

export function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64.replace(/\s/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  // String.fromCharCode takes its bytes as arguments, which overflows the
  // stack somewhere past 100k: go in chunks.
  for (let i = 0; i < bytes.length; i += 0x8000)
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** How far Git looks for a NUL byte before calling a file binary. */
const SNIFF_BYTES = 8000;

export function decodeFile(bytes: Uint8Array): DecodedFile {
  if (bytes[0] === 0xff && bytes[1] === 0xfe)
    return {
      binary: false,
      text: new TextDecoder("utf-16le").decode(bytes),
      encoding: "utf-16le",
      bom: true,
    };
  if (bytes[0] === 0xfe && bytes[1] === 0xff)
    return {
      binary: false,
      text: new TextDecoder("utf-16be").decode(bytes),
      encoding: "utf-16be",
      bom: true,
    };
  if (bytes.subarray(0, SNIFF_BYTES).includes(0)) return { binary: true };
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return { binary: false, text, encoding: "utf-8", bom };
  } catch {
    return {
      binary: false,
      text: new TextDecoder("windows-1252").decode(bytes),
      encoding: "windows-1252",
      bom: false,
    };
  }
}

export type LfsPointer = { oid: string; size: number };

/** An LFS-tracked file is stored in Git as this three-line text pointer. */
export function parseLfsPointer(text: string): LfsPointer | null {
  if (text.length > 1024 || !text.startsWith("version https://git-lfs.github.com/spec/"))
    return null;
  const oid = /^oid sha256:([0-9a-f]{64})$/m.exec(text)?.[1];
  const size = /^size (\d+)$/m.exec(text)?.[1];
  return oid && size ? { oid, size: Number(size) } : null;
}

/**
 * A blob's exact bytes, up to 100 MB. GitHub labels them `text/plain;
 * charset=utf-8` whatever they are, and Octokit would decode them as such, so
 * take the raw stream.
 */
export async function fetchBlobBytes(
  owner: string,
  repo: string,
  sha: string,
  signal?: AbortSignal,
): Promise<Uint8Array<ArrayBuffer>> {
  const res = await getGitHubClient().request("GET /repos/{owner}/{repo}/git/blobs/{file_sha}", {
    owner,
    repo,
    file_sha: sha,
    headers: { accept: "application/vnd.github.raw+json" },
    request: { parseSuccessResponseBody: false, signal },
  });
  return new Uint8Array(await new Response(res.data as unknown as ReadableStream).arrayBuffer());
}

const MIME: Record<string, string> = {
  svg: "image/svg+xml",
  png: "image/png",
  apng: "image/apng",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  bmp: "image/bmp",
  ico: "image/x-icon",
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  ogv: "video/ogg",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/ogg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  flac: "audio/flac",
  pdf: "application/pdf",
};

export function mimeForExtension(ext: string): string {
  return MIME[ext] ?? "application/octet-stream";
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1023.95 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value < 10 ? value.toFixed(1).replace(/\.0$/, "") : Math.round(value)} ${units[unit]}`;
}
