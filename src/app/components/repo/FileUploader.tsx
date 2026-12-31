import { useNavigate } from "@tanstack/react-router";
import { Upload, X } from "lucide-react";
import { useRef, useState } from "react";
import { CommitDialog } from "@/app/components/repo/CommitDialog";
import { pathProblem } from "@/app/components/repo/editorText";
import { useLeaveGuard } from "@/app/components/repo/useLeaveGuard";
import { WorkflowNotice } from "@/app/components/repo/WorkflowNotice";
import { Button } from "@/app/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/app/components/ui/field";
import { Input } from "@/app/components/ui/input";
import { useDebouncedValue } from "@/app/hooks/useDebouncedValue";
import { useRepoContents } from "@/app/hooks/useRepoContents";
import { useLockedWorkflow } from "@/app/hooks/useTokenScopes";
import { cn } from "@/app/lib/cn";
import { useCanMutate } from "@/app/lib/connectivity";
import { errorStatus } from "@/app/lib/github/errors";
import { formatBytes } from "@/app/lib/github/fileBytes";

/** GitHub's own limit for a file added in the browser. */
const FILE_BYTES = 25 * 1024 * 1024;
/** One commit is one request; past this it times out. */
const TOTAL_BYTES = 40 * 1024 * 1024;

type Picked = { name: string; bytes: Uint8Array };

export function FileUploader({
  owner,
  repo,
  branch,
  directory: initialDirectory,
  empty,
}: {
  owner: string;
  repo: string;
  branch: string;
  directory: string;
  empty: boolean;
}) {
  const navigate = useNavigate();
  const { canMutate, reason } = useCanMutate();
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<Picked[]>([]);
  const [refused, setRefused] = useState<string[]>([]);
  const [over, setOver] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [folder, setFolder] = useState(initialDirectory);
  const directory = folder.trim().replace(/\/+$/, "");
  const folderProblem = directory ? pathProblem(directory) : null;
  const settled = useDebouncedValue(directory, 300);

  // What is there already decides which files are replaced.
  const listing = useRepoContents(owner, repo, settled, branch, {
    enabled: !empty && !folderProblem,
  });
  const missingFolder = errorStatus(listing.error) === 404;
  const known = empty || (settled === directory && (!!listing.data || missingFolder));
  const existing = new Map(
    (missingFolder || empty ? [] : (listing.data ?? []))
      .filter((entry) => entry.type !== "dir")
      .map((entry) => [entry.path, entry.sha]),
  );
  const pathOf = (name: string) => (directory ? `${directory}/${name}` : name);
  // The folder alone is enough to say so before anything is chosen.
  const locked = useLockedWorkflow([pathOf(""), ...files.map((file) => pathOf(file.name))]);
  const total = files.reduce((sum, file) => sum + file.bytes.length, 0);

  const guard = useLeaveGuard(files.length > 0, {
    title: "Leave without committing?",
    description: "These files aren't on GitHub yet, and you will have to choose them again.",
  });

  async function add(list: Iterable<File>) {
    const problems: string[] = [];
    const next: Picked[] = [];
    let size = total;
    for (const file of list) {
      if (file.size > FILE_BYTES) {
        problems.push(
          `${file.name} is ${formatBytes(file.size)}. The limit here is 25 MB per file.`,
        );
        continue;
      }
      if (size + file.size > TOTAL_BYTES) {
        problems.push(`${file.name} takes this commit over 40 MB. Add it in another one.`);
        continue;
      }
      try {
        next.push({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
        size += file.size;
      } catch {
        // A dropped folder arrives as a file that can't be read.
        problems.push(`${file.name} couldn't be read. Folders have to be added with git.`);
      }
    }
    const names = new Set(next.map((file) => file.name));
    setFiles((held) => [...held.filter((file) => !names.has(file.name)), ...next]);
    setRefused(problems);
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Field data-invalid={!!folderProblem}>
        <FieldLabel htmlFor="upload-folder">Folder</FieldLabel>
        <Input
          id="upload-folder"
          value={folder}
          onChange={(e) => setFolder(e.target.value)}
          placeholder="The top of the repository"
          aria-invalid={!!folderProblem}
          autoComplete="off"
          spellCheck={false}
          className="font-mono"
        />
        {folderProblem ? (
          <FieldError>{folderProblem}</FieldError>
        ) : (
          missingFolder &&
          directory && <FieldDescription>A new folder, made by this commit.</FieldDescription>
        )}
      </Field>
      {locked && (
        <WorkflowNotice
          owner={owner}
          repo={repo}
          branch={branch}
          path={directory}
          action="upload"
        />
      )}
      <button
        type="button"
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void add([...e.dataTransfer.files]);
        }}
        className={cn(
          "flex flex-col items-center gap-2 rounded-md border border-dashed border-border px-4 py-10 text-ui text-muted-foreground outline-none transition-colors hover:bg-muted focus-visible:ring-1 focus-visible:ring-ring",
          over && "bg-accent text-foreground",
        )}
      >
        <Upload className="size-5" aria-hidden />
        Drop files here, or choose them
      </button>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          void add([...(e.target.files ?? [])]);
          // The same file can be picked again after it is removed.
          e.target.value = "";
        }}
      />
      {refused.length > 0 && (
        <ul role="alert" className="flex flex-col gap-1 text-ui text-destructive">
          {refused.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      )}
      {files.length > 0 && (
        <ul className="divide-y divide-border rounded-md border border-border">
          {files.map((file) => (
            <li key={file.name} className="flex items-center gap-3 px-3 py-1.5 text-ui">
              <span className="min-w-0 flex-1 truncate font-mono" title={pathOf(file.name)}>
                {file.name}
              </span>
              {existing.has(pathOf(file.name)) && (
                <span className="shrink-0 text-caption text-attention">
                  Replaces the file there now
                </span>
              )}
              <span className="shrink-0 font-mono text-caption text-muted-foreground tabular-nums">
                {formatBytes(file.bytes.length)}
              </span>
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={`Remove ${file.name}`}
                title="Remove"
                onClick={() => setFiles(files.filter((held) => held !== file))}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {listing.isError && !missingFolder && (
        <p className="flex flex-wrap items-center gap-2 text-ui text-muted-foreground">
          Couldn't check which of these files already exist.
          <Button size="xs" variant="secondary" onClick={() => void listing.refetch()}>
            Try again
          </Button>
        </p>
      )}
      <Button
        className="self-start"
        disabled={files.length === 0 || !!folderProblem || !known || !canMutate || !!locked}
        title={reason}
        onClick={() => setCommitting(true)}
      >
        Commit {files.length > 0 && files.length} {files.length === 1 ? "file" : "files"}…
      </Button>
      <CommitDialog
        open={committing}
        onOpenChange={setCommitting}
        owner={owner}
        repo={repo}
        branch={branch}
        empty={empty}
        title="Commit files"
        defaultHeadline={files.length === 1 ? `Add ${files[0]?.name}` : `Add ${files.length} files`}
        changes={() => ({
          additions: files.map((file) => ({ path: pathOf(file.name), bytes: file.bytes })),
          expected: Object.fromEntries(
            files.map((file) => [pathOf(file.name), existing.get(pathOf(file.name)) ?? null]),
          ),
        })}
        conflictAction={
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => {
              setCommitting(false);
              void listing.refetch();
            }}
          >
            Check the folder again
          </Button>
        }
        onCommitted={(result, here) => {
          if (!here) return;
          guard.allow();
          void navigate({
            to: "/$owner/$repo/code",
            params: { owner, repo },
            search: { branch: result.branch, path: directory || undefined },
            replace: true,
          });
        }}
      />
      {guard.dialog}
    </div>
  );
}
