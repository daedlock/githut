import { useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { FileDiff } from "@/app/components/code/FileDiff";
import { computePatch } from "@/app/components/code/lineDiff";
import { MarkupRenderer } from "@/app/components/MarkupRenderer";
import { CodeEditor } from "@/app/components/repo/CodeEditor";
import { CommitDialog } from "@/app/components/repo/CommitDialog";
import { fromFile, pathProblem, toBytes } from "@/app/components/repo/editorText";
import { useLeaveGuard } from "@/app/components/repo/useLeaveGuard";
import { WorkflowNotice } from "@/app/components/repo/WorkflowNotice";
import { Button } from "@/app/components/ui/button";
import { ConfirmDialog } from "@/app/components/ui/confirm-dialog";
import { Field, FieldError, FieldLabel } from "@/app/components/ui/field";
import { Input } from "@/app/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/app/components/ui/tabs";
import type { RepoFile } from "@/app/hooks/useRepoFile";
import { useLockedWorkflow } from "@/app/hooks/useTokenScopes";
import { useCanMutate } from "@/app/lib/connectivity";
import { detectLang } from "@/app/lib/detectLang";
import { draftKey, useDraftsStore } from "@/app/stores/drafts";

/** Drafts share the browser's few megabytes with every unsent comment. */
const DRAFT_CHARS = 256_000;

type Draft = { text: string; path: string; sha: string | null };
type View = "edit" | "preview" | "changes";

function readDraft(key: string): Draft | null {
  try {
    const draft = JSON.parse(useDraftsStore.getState().drafts[key]?.body ?? "") as Draft;
    return typeof draft.text === "string" && typeof draft.path === "string" ? draft : null;
  } catch {
    return null;
  }
}

/** Edits a text file, or writes a new one when there is no `file`. */
export function FileEditor({
  owner,
  repo,
  branch,
  file,
  directory = "",
  empty,
  onReload,
}: {
  owner: string;
  repo: string;
  branch: string;
  file?: RepoFile;
  /** Where a new file starts. */
  directory?: string;
  /** The repository has no commits yet. */
  empty: boolean;
  onReload: () => Promise<unknown>;
}) {
  const navigate = useNavigate();
  const { canMutate, reason } = useCanMutate();
  const original = useMemo(() => fromFile(file?.content ?? ""), [file?.content]);
  const initial: Draft = {
    text: original.text,
    path: file?.path ?? (directory ? `${directory}/` : ""),
    sha: file?.sha ?? null,
  };
  const key = draftKey(
    `${owner}/${repo}/file/${branch}`.toLowerCase(),
    file ? `edit:${file.path}` : `new:${directory}`,
  );
  // Null until something is typed, so an untouched page follows the branch.
  const [draft, setDraft] = useState<Draft | null>(() => readDraft(key));
  const [restored, setRestored] = useState(!!draft);
  const current = draft ?? initial;
  const changed = current.text !== initial.text || current.path !== initial.path;
  const tooBigToKeep = current.text.length > DRAFT_CHARS;
  const done = useRef(false);

  // Saving writes every draft at once, so not on each key.
  const pending = useRef<{ key: string; draft: Draft | null; changed: boolean }>(undefined);
  pending.current = { key, draft, changed: changed && !tooBigToKeep };
  const flush = useRef(() => {
    const now = pending.current;
    if (!now || done.current) return;
    const { setDraft: save, clearDraft } = useDraftsStore.getState();
    if (now.draft && now.changed) save(now.key, JSON.stringify(now.draft));
    else clearDraft(now.key);
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: each change restarts the wait.
  useEffect(() => {
    const timer = setTimeout(flush.current, 500);
    return () => clearTimeout(timer);
  }, [draft]);
  useEffect(() => {
    const save = flush.current;
    window.addEventListener("pagehide", save);
    return () => {
      window.removeEventListener("pagehide", save);
      save();
    };
  }, []);

  const update = (next: Partial<Draft>) => setDraft({ ...current, ...next });
  const [view, setView] = useState<View>("edit");
  const [touched, setTouched] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const path = current.path.trim();
  const problem = pathProblem(path);
  const renamed = !!file && path !== file.path;
  const locked = useLockedWorkflow(file ? [file.path, path] : [path]);
  const lang = detectLang(path);
  const previewable = lang === "markdown" || lang === "mdx" || lang === "org";
  const moved = !!draft && changed && current.sha !== initial.sha;
  const shown = view === "preview" && !previewable ? "edit" : view;

  const guard = useLeaveGuard(changed, {
    title: "Leave without committing?",
    description: tooBigToKeep
      ? "This file is too large to keep as a draft. Your changes will be lost."
      : "Your changes aren't on GitHub yet. They are kept on this device for 30 days, and are here when you open this file again.",
  });

  /** Keeps what was typed, now measured against what the branch holds. */
  async function rebase() {
    setReloading(true);
    await onReload();
    setReloading(false);
    setCommitting(false);
    setView("changes");
  }

  const name = path.slice(path.lastIndexOf("/") + 1);
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-end gap-2">
        <Field className="min-w-0 flex-1 basis-60" data-invalid={touched && !!problem}>
          <FieldLabel htmlFor="edit-path">File</FieldLabel>
          <Input
            id="edit-path"
            value={current.path}
            onChange={(e) => update({ path: e.target.value })}
            onBlur={() => setTouched(true)}
            placeholder="folder/name.txt"
            aria-invalid={touched && !!problem}
            autoFocus={!file}
            autoComplete="off"
            spellCheck={false}
            className="font-mono"
          />
        </Field>
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            onClick={() =>
              void navigate({
                to: "/$owner/$repo/code",
                params: { owner, repo },
                search: file
                  ? { branch, path: file.path, view: "blob" }
                  : { branch, path: directory || undefined },
              })
            }
          >
            Cancel
          </Button>
          <Button
            disabled={!canMutate || !!locked || (!!file && !changed)}
            title={reason ?? (file && !changed ? "Nothing has changed yet" : undefined)}
            onClick={() => {
              setTouched(true);
              if (!problem) setCommitting(true);
            }}
          >
            Commit…
          </Button>
        </div>
      </div>
      {touched && problem && <FieldError>{problem}</FieldError>}
      {renamed && !problem && (
        <p className="text-ui text-muted-foreground">
          Renames <span className="font-mono text-caption break-all">{file.path}</span>.
        </p>
      )}
      {locked && (
        <WorkflowNotice
          owner={owner}
          repo={repo}
          branch={branch}
          path={file?.path ?? path}
          action={file ? "edit" : "new"}
        />
      )}
      {restored && changed && (
        <Notice action="Discard them" onAction={() => setDiscarding(true)}>
          These are the changes you left here earlier.
        </Notice>
      )}
      {moved && (
        <Notice action="Use the new version" onAction={() => update({ sha: initial.sha })}>
          This file changed on {branch} after you began. Look at Changes: anything removed there
          that you didn't remove is somebody else's work.
        </Notice>
      )}
      {original.mixed && (
        <p className="text-ui text-muted-foreground">
          This file mixes two kinds of line ending. Committing makes them all{" "}
          {original.eol === "\n" ? "LF" : "CRLF"}.
        </p>
      )}

      <div className="min-w-0 overflow-hidden rounded-md border border-border">
        <div className="flex h-10 items-center gap-2 border-b border-border px-2">
          <Tabs value={shown} onValueChange={(next) => setView(next as View)}>
            <TabsList>
              <TabsTrigger value="edit">Edit</TabsTrigger>
              {previewable && <TabsTrigger value="preview">Preview</TabsTrigger>}
              <TabsTrigger value="changes">Changes</TabsTrigger>
            </TabsList>
          </Tabs>
          <span className="ml-auto truncate font-mono text-caption text-muted-foreground">
            {branch}
          </span>
        </div>
        {shown === "edit" ? (
          <CodeEditor
            value={current.text}
            onChange={(text) => update({ text })}
            lang={lang}
            label={name ? `Contents of ${name}` : "File contents"}
            autoFocus={!!file}
            className="h-[70vh]"
          />
        ) : shown === "preview" ? (
          <div className="readme-prose max-w-none [overflow-wrap:anywhere] p-4">
            <MarkupRenderer
              path={path}
              assetContext={{
                owner,
                repo,
                ref: branch,
                basePath: path.split("/").slice(0, -1).join("/"),
              }}
              repoContext={{ owner, repo }}
            >
              {current.text}
            </MarkupRenderer>
          </div>
        ) : (
          <Changes before={original.text} after={current.text} path={path} lang={lang} />
        )}
      </div>

      <CommitDialog
        open={committing}
        onOpenChange={setCommitting}
        owner={owner}
        repo={repo}
        branch={branch}
        empty={empty}
        title="Commit changes"
        defaultHeadline={
          !file
            ? `Create ${name}`
            : renamed && current.text === initial.text
              ? `Rename ${file.name} to ${name}`
              : `Update ${name}`
        }
        changes={() => ({
          additions: [{ path, bytes: toBytes(current.text, original.eol, !!file?.bom) }],
          deletions: renamed ? [file.path] : [],
          expected: {
            ...(file ? { [file.path]: current.sha } : {}),
            ...(!file || renamed ? { [path]: null } : {}),
          },
        })}
        conflictAction={
          file && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={reloading}
              onClick={() => void rebase()}
            >
              {reloading ? "Loading…" : "Compare with the new version"}
            </Button>
          )
        }
        onCommitted={(result, here) => {
          done.current = true;
          useDraftsStore.getState().clearDraft(key);
          if (!here) return;
          guard.allow();
          void navigate({
            to: "/$owner/$repo/code",
            params: { owner, repo },
            search: { branch: result.branch, path, view: "blob" },
            replace: true,
          });
        }}
      />
      <ConfirmDialog
        open={discarding}
        onOpenChange={setDiscarding}
        title="Discard your changes?"
        description="What you typed here is gone for good. The file on GitHub stays as it is."
        confirmLabel="Discard"
        destructive
        onConfirm={() => {
          setDraft(null);
          setRestored(false);
        }}
      />
      {guard.dialog}
    </div>
  );
}

function Notice({
  children,
  action,
  onAction,
}: {
  children: React.ReactNode;
  action: string;
  onAction: () => void;
}) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-muted px-3 py-2 text-ui"
    >
      <p className="min-w-0 flex-1 basis-60">{children}</p>
      <Button size="xs" variant="secondary" onClick={onAction}>
        {action}
      </Button>
    </div>
  );
}

function Changes({
  before,
  after,
  path,
  lang,
}: {
  before: string;
  after: string;
  path: string;
  lang: string;
}) {
  const diff = useMemo(() => computePatch(before, after), [before, after]);
  if (before === after)
    return (
      <p className="px-4 py-10 text-center text-ui text-muted-foreground">
        The text is the same as on the branch.
      </p>
    );
  return (
    <FileDiff
      filename={path}
      status={before ? "modified" : "added"}
      additions={diff.additions}
      deletions={diff.deletions}
      patch={diff.patch}
      lang={lang}
      embedded
    />
  );
}
