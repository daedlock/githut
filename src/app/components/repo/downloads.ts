import { toast } from "sonner";
import { saveBlob } from "@/app/hooks/useObjectUrl";
import { describeError } from "@/app/lib/github/errors";
import { fetchBlobBytes, mimeForExtension } from "@/app/lib/github/fileBytes";
import { extensionOf } from "@/app/lib/github/media";

/** Save a file's exact bytes. The token is needed for private repositories, so a plain link won't do. */
export async function downloadFile(
  owner: string,
  repo: string,
  file: { path: string; name: string; sha: string },
) {
  try {
    const bytes = await fetchBlobBytes(owner, repo, file.sha);
    saveBlob(new Blob([bytes], { type: mimeForExtension(extensionOf(file.path)) }), file.name);
  } catch (error) {
    toast.error(`Couldn't download ${file.name}`, { description: describeError(error) });
  }
}

export async function copyText(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${what} copied`);
  } catch {
    toast.error(`Couldn't copy the ${what.toLowerCase()}`, {
      description: "The browser blocked access to the clipboard.",
    });
  }
}
