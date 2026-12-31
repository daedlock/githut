import { ExternalLink } from "lucide-react";
import { Button } from "@/app/components/ui/button";
import { githubBlobUrl } from "@/app/lib/github/media";

const VERB = { edit: "Edit", new: "Create", upload: "Upload", delete: "Delete" };

/** Says that this sign-in can't change workflow files, and where it can be done. */
export function WorkflowNotice({
  owner,
  repo,
  branch,
  path,
  action,
}: {
  owner: string;
  repo: string;
  branch: string;
  /** The file, or the folder to upload to. */
  path: string;
  action: keyof typeof VERB;
}) {
  // A new file is named on GitHub's page, which opens in its folder.
  const at = action === "new" ? path.slice(0, path.lastIndexOf("/")) : path;
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-muted px-3 py-2 text-ui"
    >
      <p className="min-w-0 flex-1 basis-60">
        GitHub doesn't let githut change workflow files, the ones in{" "}
        <span className="font-mono text-caption">.github/workflows</span>.
      </p>
      <Button asChild size="xs" variant="secondary">
        <a
          href={githubBlobUrl(owner, repo, branch, at).replace("/blob/", `/${action}/`)}
          target="_blank"
          rel="noreferrer"
        >
          {VERB[action]} on GitHub
          <ExternalLink data-icon="inline-end" />
        </a>
      </Button>
    </div>
  );
}
