/** The item's title and description, read and edited in place. */
import { Pencil } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { GithubMarkdown } from "@/app/components/GithubMarkdown";
import { ComposeBox } from "@/app/components/ui/ComposeBox";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import { Textarea } from "@/app/components/ui/textarea";
import { TipButton } from "@/app/features/pulls/components/TipButton";
import { cn } from "@/app/lib/cn";
import { useDraft } from "@/app/stores/drafts";
import type { ItemContent } from "../data/types";

export function EditableTitle({
  title,
  compact,
  editable,
  onSave,
  titleRef,
}: {
  title: string;
  compact: boolean;
  editable: boolean;
  /** Resolves to false when the save failed. */
  onSave: (title: string) => Promise<boolean>;
  titleRef: React.RefObject<HTMLHeadingElement | null>;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  // Enter and Escape both blur the box on their way out: only the first counts.
  const closed = useRef(false);
  const type = compact ? "text-title" : "text-heading";
  const start = (text: string) => {
    closed.current = false;
    setDraft(text);
  };
  const finish = async (save: boolean) => {
    if (closed.current || draft === null) return;
    closed.current = true;
    const next = draft.trim();
    setDraft(null);
    // A failed save hands the text back to try again.
    if (save && next && next !== title && !(await onSave(next))) start(next);
  };
  if (draft !== null)
    return (
      <Textarea
        autoFocus
        aria-label="Title"
        value={draft}
        rows={1}
        onChange={(e) => setDraft(e.target.value.replace(/\n/g, " "))}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter") {
            e.preventDefault();
            void finish(true);
          }
          if (e.key === "Escape") void finish(false);
        }}
        onBlur={() => void finish(true)}
        className={cn(
          type,
          "min-h-0 resize-none rounded-md border-0 bg-transparent px-0 py-0 font-[475] tracking-tight shadow-none [field-sizing:content] focus-visible:ring-0 dark:bg-transparent",
        )}
      />
    );
  return (
    <div className="group/title flex items-start gap-1">
      <h2
        ref={titleRef}
        tabIndex={-1}
        onClick={() => editable && !getSelection()?.toString() && start(title)}
        onKeyDown={(e) => {
          if (!editable || e.key !== "Enter") return;
          e.preventDefault();
          start(title);
        }}
        className={cn(
          type,
          "min-w-0 font-[475] tracking-tight text-foreground outline-none [overflow-wrap:anywhere]",
          editable && "cursor-text",
        )}
      >
        {title}
      </h2>
      {editable && (
        <TipButton
          icon={Pencil}
          label="Edit title"
          onClick={() => start(title)}
          className="opacity-0 transition-opacity duration-120 group-hover/title:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
        />
      )}
    </div>
  );
}

/** The description's editor state, so an empty one can open from the "Add" row. */
export function useDescriptionEditor(content: ItemContent, body: string | undefined) {
  const [text, setText, discard] = useDraft(`projects/item/${content.id}#description`);
  // Text left behind by j/k or a closed tab opens again as an unfinished edit.
  const [editing, setEditing] = useState(() => !!text);
  // Only an edit the reader just started takes focus: a peek leaves it on the row.
  const [started, setStarted] = useState(false);
  return {
    editing,
    started,
    text,
    setText,
    start: useCallback(() => {
      setText(body ?? "");
      setStarted(true);
      setEditing(true);
    }, [body, setText]),
    close: useCallback(() => {
      discard();
      setEditing(false);
    }, [discard]),
  };
}

export function Description({
  content,
  body,
  loading,
  editable,
  editor,
  onSave,
}: {
  content: ItemContent;
  body: string | undefined;
  loading: boolean;
  editable: boolean;
  editor: ReturnType<typeof useDescriptionEditor>;
  /** Resolves to false when the save failed. */
  onSave: (body: string) => Promise<boolean>;
}) {
  const [saving, setSaving] = useState(false);
  const owner = content.repository?.owner ?? "";
  const repo = content.repository?.name ?? "";
  // GithubMarkdown re-parses when the callback changes, so keep one.
  const save = useRef(onSave);
  useEffect(() => {
    save.current = onSave;
  });
  const tick = useCallback((next: string) => void save.current(next), []);

  if (editable && editor.editing && !loading)
    return (
      <ComposeBox
        label="Description"
        placeholder="Add a description"
        owner={owner}
        repo={repo}
        value={editor.text}
        onChange={editor.setText}
        autoFocus={editor.started}
        rows={8}
        submitLabel="Save"
        allowEmpty
        submitPending={saving}
        onCancel={editor.close}
        onSubmit={async () => {
          if (editor.text === (body ?? "")) return editor.close();
          setSaving(true);
          const saved = await onSave(editor.text);
          setSaving(false);
          if (saved) editor.close();
        }}
      />
    );
  if (loading)
    return (
      <SkeletonGroup className="flex flex-col gap-2" label="Loading the description">
        <Skeleton className="h-3.5 w-11/12" />
        <Skeleton className="h-3.5 w-9/12" />
        <Skeleton className="h-3.5 w-10/12" />
      </SkeletonGroup>
    );
  if (!body?.trim()) return null;
  return (
    <section aria-label="Description" className="group/desc relative">
      <div className="readme-prose max-w-none text-body [overflow-wrap:anywhere]">
        <GithubMarkdown
          repoContext={owner ? { owner, repo } : undefined}
          onTaskChange={editable ? tick : undefined}
        >
          {body}
        </GithubMarkdown>
      </div>
      {editable && (
        <span className="absolute -top-1 right-0 rounded-md bg-background opacity-0 transition-opacity duration-120 group-hover/desc:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100">
          <TipButton icon={Pencil} label="Edit description" onClick={editor.start} />
        </span>
      )}
    </section>
  );
}
