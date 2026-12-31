import {
  Bold,
  CheckCircle2,
  CircleDot,
  Code,
  GitPullRequest,
  Heading,
  ImagePlus,
  Italic,
  Link as LinkIcon,
  List,
  ListChecks,
  ListOrdered,
  type LucideIcon,
  Quote,
  Send,
} from "lucide-react";
import {
  type ReactNode,
  type Ref,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { GithubMarkdown } from "@/app/components/GithubMarkdown";
import { Avatar } from "@/app/components/ui/avatar";
import { Button } from "@/app/components/ui/button";
import { ConfirmDialog } from "@/app/components/ui/confirm-dialog";
import { Popover, PopoverAnchor, PopoverContent } from "@/app/components/ui/popover";
import { Skeleton } from "@/app/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/app/components/ui/tabs";
import { useDebouncedValue } from "@/app/hooks/useDebouncedValue";
import { type MentionItem, type MentionUser, useMentionSearch } from "@/app/hooks/useMentionSearch";
import { useRepo } from "@/app/hooks/useRepo";
import { cn } from "@/app/lib/cn";
import { useCanMutate } from "@/app/lib/connectivity";
import { type FormatKind, formatMarkdown } from "@/app/lib/markdownFormat";
import { useAuthStore } from "@/app/stores/auth";

const TOOLS: { kind: FormatKind; label: string; icon: LucideIcon; keys?: string }[] = [
  { kind: "heading", label: "Heading", icon: Heading },
  { kind: "bold", label: "Bold", icon: Bold, keys: "B" },
  { kind: "italic", label: "Italic", icon: Italic, keys: "I" },
  { kind: "quote", label: "Quote", icon: Quote },
  { kind: "code", label: "Code", icon: Code, keys: "E" },
  { kind: "link", label: "Link", icon: LinkIcon },
  { kind: "bullets", label: "Bulleted list", icon: List },
  { kind: "numbers", label: "Numbered list", icon: ListOrdered },
  { kind: "tasks", label: "Task list", icon: ListChecks },
];

/** What /api/upload keeps (src/worker/index.ts). */
const UPLOAD_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/** Private repositories whose public-link notice was accepted this session. */
const publicLinksAccepted = new Set<string>();

function uploadProblem(file: File): string | null {
  if (!UPLOAD_TYPES.includes(file.type))
    return `${file.name} can't be attached. Use a PNG, JPEG, GIF or WebP image.`;
  if (file.size > MAX_UPLOAD_BYTES) return `${file.name} is over the 10 MB limit.`;
  return null;
}

// ─── Trigger detection ───────────────────────────────────────────────────────

type Trigger = {
  type: "@" | "#";
  query: string;
  startIndex: number;
};

function detectTrigger(text: string, cursorPos: number): Trigger | null {
  let i = cursorPos - 1;
  while (i >= 0 && !/[\s\n]/.test(text[i] ?? "")) i--;
  const wordStart = i + 1;
  const word = text.slice(wordStart, cursorPos);
  if (word.startsWith("@")) return { type: "@", query: word.slice(1), startIndex: wordStart };
  if (word.startsWith("#")) return { type: "#", query: word.slice(1), startIndex: wordStart };
  return null;
}

// ─── Caret pixel coords (mirror-div technique) ───────────────────────────────

const CARET_STYLE_PROPS = [
  "boxSizing",
  "fontFamily",
  "fontSize",
  "fontStyle",
  "fontVariant",
  "fontWeight",
  "letterSpacing",
  "wordSpacing",
  "lineHeight",
  "textTransform",
  "textIndent",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "borderTopWidth",
  "borderRightWidth",
  "borderBottomWidth",
  "borderLeftWidth",
] as const;

function getCaretCoords(textarea: HTMLTextAreaElement, position: number): DOMRect {
  const computed = window.getComputedStyle(textarea);
  const mirror = document.createElement("div");

  const target = mirror.style as unknown as Record<string, string>;
  for (const prop of CARET_STYLE_PROPS) {
    target[prop] = computed[prop];
  }
  Object.assign(mirror.style, {
    position: "fixed",
    visibility: "hidden",
    top: "0",
    left: "-9999px",
    whiteSpace: "pre-wrap",
    wordWrap: "break-word",
    overflowWrap: "break-word",
    overflow: "hidden",
    width: `${textarea.clientWidth}px`,
    height: "auto",
  });

  document.body.appendChild(mirror);
  mirror.textContent = textarea.value.slice(0, position);

  const marker = document.createElement("span");
  marker.textContent = "​";
  mirror.appendChild(marker);

  const markerRect = marker.getBoundingClientRect();
  const mirrorRect = mirror.getBoundingClientRect();
  const textareaRect = textarea.getBoundingClientRect();

  const offsetTop = markerRect.top - mirrorRect.top;
  const offsetLeft = markerRect.left - mirrorRect.left;
  const lineHeight =
    Number.parseFloat(computed.lineHeight) || Number.parseFloat(computed.fontSize) * 1.4;

  document.body.removeChild(mirror);

  return new DOMRect(
    textareaRect.left + offsetLeft,
    textareaRect.top + offsetTop - textarea.scrollTop,
    1,
    lineHeight,
  );
}

// ─── Row ────────────────────────────────────────────────────────────────────

function Row({
  item,
  selected,
  onSelect,
}: {
  item: MentionItem;
  selected: boolean;
  onSelect: (item: MentionItem) => void;
}) {
  return (
    <button
      type="button"
      onMouseDown={(e) => {
        e.preventDefault();
        onSelect(item);
      }}
      className={cn(
        "flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left outline-hidden select-none",
        "transition-colors duration-75",
        selected
          ? "bg-[var(--color-popover-active)] text-foreground"
          : "hover:bg-[var(--color-popover-active)]",
      )}
    >
      {item.kind === "@" ? (
        <>
          <Avatar login={item.login} avatarUrl={item.avatar} size="sm" />
          <span className="min-w-0 flex-1 truncate text-caption text-foreground">{item.login}</span>
        </>
      ) : (
        <>
          {item.isPR ? (
            <GitPullRequest
              className={cn(
                "size-3.5 shrink-0",
                item.state === "open" ? "text-[var(--color-success)]" : "text-muted-foreground",
              )}
            />
          ) : item.state === "open" ? (
            <CircleDot className="size-3.5 shrink-0 text-[var(--color-success)]" />
          ) : (
            <CheckCircle2 className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          <span className="font-mono text-caption text-muted-foreground tabular-nums">
            #{item.number}
          </span>
          <span className="min-w-0 flex-1 truncate text-caption text-foreground">{item.title}</span>
        </>
      )}
    </button>
  );
}

// ─── ComposeBox ─────────────────────────────────────────────────────────────

export type ComposeBoxHandle = {
  /** Put the cursor at the end of the text, leaving the preview if it's open. */
  focus: () => void;
};

export interface ComposeBoxProps {
  owner: string;
  repo: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  onCancel?: () => void;
  submitLabel?: string;
  cancelLabel?: string;
  submitDisabled?: boolean;
  submitPending?: boolean;
  placeholder?: string;
  rows?: number;
  disabled?: boolean;
  autoFocus?: boolean;
  className?: string;
  participants?: MentionUser[];
  /** Submitting nothing is meaningful, e.g. clearing a description. */
  allowEmpty?: boolean;
  /** Buttons shown just before the submit button, e.g. "Close issue". */
  actions?: ReactNode;
  /** Names the text field; the placeholder does when left out. */
  label?: string;
  /** For a visible `<label htmlFor>` and error text next to the box. */
  id?: string;
  invalid?: boolean;
  describedBy?: string;
  handle?: Ref<ComposeBoxHandle>;
}

export function ComposeBox({
  owner,
  repo,
  value,
  onChange,
  onSubmit,
  onCancel,
  submitLabel = "Comment",
  cancelLabel = "Cancel",
  submitDisabled,
  submitPending,
  placeholder = "Leave a comment",
  rows = 5,
  disabled,
  autoFocus,
  className,
  participants,
  allowEmpty,
  actions,
  label,
  id,
  invalid,
  describedBy,
  handle,
}: ComposeBoxProps) {
  // Offline or signed out: keep the draft, block sending it.
  const { canMutate, reason: cannotMutateReason } = useCanMutate();
  const [mode, setMode] = useState<"write" | "preview">("write");
  const [uploads, setUploads] = useState(0);
  const uploading = uploads > 0;
  // What the box opened with: Escape closes it only while nothing would be lost.
  const [initialValue] = useState(value);
  const [trigger, setTrigger] = useState<Trigger | null>(null);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useImperativeHandle(
    handle,
    () => ({
      focus: () => {
        setMode("write");
        requestAnimationFrame(() => {
          const ta = textareaRef.current;
          if (!ta) return;
          ta.focus();
          ta.setSelectionRange(ta.value.length, ta.value.length);
          ta.scrollTop = ta.scrollHeight;
        });
      },
    }),
    [],
  );

  const triggerRef = useRef(trigger);
  triggerRef.current = trigger;
  const virtualAnchorRef = useRef<{ getBoundingClientRect(): DOMRect }>({
    getBoundingClientRect: () => {
      const t = triggerRef.current;
      const ta = textareaRef.current;
      if (!t || !ta) return new DOMRect(0, 0, 0, 0);
      return getCaretCoords(ta, t.startIndex);
    },
  });

  const debouncedQuery = useDebouncedValue(trigger?.query ?? "", 180);

  const { data: items, isFetching } = useMentionSearch(
    owner,
    repo,
    trigger?.type ?? null,
    debouncedQuery,
  );

  const dropdownItems = useMemo((): MentionItem[] => {
    const api = items ?? [];
    if (!participants?.length || trigger?.type !== "@") return api;
    const q = debouncedQuery.toLowerCase();
    const apiLogins = new Set(
      api.filter((i): i is MentionUser => i.kind === "@").map((i) => i.login),
    );
    const seed = participants.filter(
      (p) => !apiLogins.has(p.login) && (!q || p.login.toLowerCase().includes(q)),
    );
    return [...seed, ...api];
  }, [items, participants, trigger?.type, debouncedQuery]);

  useEffect(() => setSelectedIdx(0), [dropdownItems]);

  const insertCompletion = useCallback(
    (item: MentionItem) => {
      if (!textareaRef.current || !trigger) return;
      const cursorPos = textareaRef.current.selectionStart ?? value.length;
      const before = value.slice(0, trigger.startIndex);
      const after = value.slice(cursorPos);
      const insertion = item.kind === "@" ? `@${item.login} ` : `#${item.number} `;
      const next = before + insertion + after;
      onChange(next);
      setTrigger(null);
      const newCursor = before.length + insertion.length;
      requestAnimationFrame(() => {
        textareaRef.current?.focus();
        textareaRef.current?.setSelectionRange(newCursor, newCursor);
      });
    },
    [trigger, value, onChange],
  );

  const valueRef = useRef(value);
  valueRef.current = value;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const { data: repoInfo } = useRepo(owner, repo);
  const [awaitingConsent, setAwaitingConsent] = useState<File[]>([]);

  async function uploadFile(file: File) {
    const token = useAuthStore.getState().token;
    if (!token) return;
    // The id keeps two files with one name apart.
    const id = crypto.randomUUID().slice(0, 4);
    const alt = file.name.replace(/[[\]]/g, "");
    const placeholder = `![Uploading ${alt} ${id}…]()`;
    const cursor = textareaRef.current?.selectionStart ?? valueRef.current.length;
    const write = (next: string) => {
      valueRef.current = next;
      onChangeRef.current(next);
    };
    write(valueRef.current.slice(0, cursor) + placeholder + valueRef.current.slice(cursor));

    try {
      const res = await fetch("/api/upload", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": file.type },
        body: await file.arrayBuffer(),
      });
      if (res.status === 401 && useAuthStore.getState().token === token)
        useAuthStore.getState().markExpired();
      if (!res.ok) throw new Error(`Upload failed: ${res.status}`);
      const { url } = (await res.json()) as { url: string };
      write(valueRef.current.replace(placeholder, () => `![${alt}](${url})`));
    } catch {
      write(valueRef.current.replace(placeholder, ""));
      toast.error(`Couldn't upload ${file.name}`, {
        action: { label: "Try again", onClick: () => void upload([file]) },
      });
    }
  }

  async function upload(files: File[]) {
    setUploads((n) => n + files.length);
    try {
      // One at a time: each one inserts at the cursor the last one left.
      for (const file of files) await uploadFile(file);
    } finally {
      setUploads((n) => n - files.length);
    }
  }

  function attach(files: File[]) {
    if (!canMutate) return;
    const ready = files.filter((file) => {
      const problem = uploadProblem(file);
      if (problem) toast.error(problem);
      return !problem;
    });
    if (ready.length === 0) return;
    if (repoInfo?.private !== false && !publicLinksAccepted.has(`${owner}/${repo}`)) {
      setAwaitingConsent(ready);
      return;
    }
    void upload(ready);
  }

  function handlePaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const files = [...(e.clipboardData?.files ?? [])];
    // Copied rich text can carry a picture of itself; the text is what was meant.
    if (files.length === 0 || e.clipboardData.getData("text/plain")) return;
    e.preventDefault();
    attach(files);
  }

  function handleDrop(e: React.DragEvent<HTMLTextAreaElement>) {
    const files = [...(e.dataTransfer?.files ?? [])];
    if (files.length === 0) return;
    e.preventDefault();
    attach(files);
  }

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    attach([...(e.target.files ?? [])]);
    e.target.value = "";
  }

  function format(kind: FormatKind) {
    const ta = textareaRef.current;
    if (!ta) return;
    const next = formatMarkdown(value, ta.selectionStart, ta.selectionEnd, kind);
    onChange(next.value);
    requestAnimationFrame(() => {
      ta.focus();
      ta.setSelectionRange(next.start, next.end);
    });
  }

  function handleChange(e: React.ChangeEvent<HTMLTextAreaElement>) {
    const next = e.target.value;
    onChange(next);
    const pos = e.target.selectionStart ?? next.length;
    setTrigger(detectTrigger(next, pos));
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      if (canSubmit) onSubmit?.();
      return;
    }
    const tool =
      (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey
        ? TOOLS.find((t) => t.keys === e.key.toUpperCase())
        : undefined;
    if (tool) {
      e.preventDefault();
      e.stopPropagation();
      format(tool.kind);
      return;
    }
    if (!trigger) {
      if (e.key === "Escape" && onCancel) {
        e.preventDefault();
        if (value.trim() === initialValue.trim()) onCancel();
        else textareaRef.current?.blur();
      }
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      setTrigger(null);
      return;
    }
    if (dropdownItems.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIdx((i) => (i + 1) % dropdownItems.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIdx((i) => (i - 1 + dropdownItems.length) % dropdownItems.length);
    } else if (e.key === "Enter" || e.key === "Tab") {
      const item = dropdownItems[selectedIdx];
      if (!item) return;
      e.preventDefault();
      insertCompletion(item);
    }
  }

  function handleSelect(e: React.SyntheticEvent<HTMLTextAreaElement>) {
    const el = e.currentTarget;
    setTrigger(detectTrigger(el.value, el.selectionStart ?? el.value.length));
  }

  function handleBlur() {
    setTimeout(() => setTrigger(null), 150);
  }

  const showSkeleton = !!trigger && isFetching && dropdownItems.length === 0;
  const showEmpty = !!trigger && !isFetching && dropdownItems.length === 0;
  const hasContent = value.trim().length > 0;
  const canSubmit =
    (hasContent || allowEmpty) && !submitDisabled && !submitPending && !uploading && canMutate;

  return (
    <div
      className={cn(
        "group/compose @container/compose flex min-w-0 flex-col rounded-lg border border-border transition-colors duration-120 hover:border-(--color-border-strong) focus-within:border-(--color-border-strong)",
        invalid && "border-destructive hover:border-destructive focus-within:border-destructive",
        className,
      )}
    >
      {/* ── Toolbar ──────────────────────────────────────────────────── */}
      <div className="flex min-h-9 flex-wrap items-center gap-x-2 border-b border-border px-1">
        <Tabs value={mode} onValueChange={(next) => setMode(next as "write" | "preview")}>
          <TabsList variant="line" className="h-9">
            <TabsTrigger value="write">Write</TabsTrigger>
            <TabsTrigger value="preview">Preview</TabsTrigger>
          </TabsList>
        </Tabs>
        {mode === "write" && (
          <div
            role="toolbar"
            aria-label="Formatting"
            className="ml-auto flex items-center text-muted-foreground"
          >
            {TOOLS.map(({ kind, label, icon: Icon, keys }) => (
              <Button
                key={kind}
                variant="ghost"
                size="icon-xs"
                aria-label={label}
                title={keys ? `${label} (${MOD}${keys})` : label}
                disabled={disabled}
                className="hidden @min-[30rem]/compose:inline-flex"
                // Keep the selection the button is about to format.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => format(kind)}
              >
                <Icon />
              </Button>
            ))}
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Attach images"
              title={cannotMutateReason ?? "Attach images"}
              disabled={disabled || !canMutate}
              onClick={() => fileInputRef.current?.click()}
            >
              <ImagePlus />
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept={UPLOAD_TYPES.join(",")}
              multiple
              className="hidden"
              onChange={handleFileSelect}
            />
          </div>
        )}
      </div>

      {/* ── Write / Preview area ─────────────────────────────────────── */}
      <div className="relative min-h-0">
        {mode === "write" && (
          <Popover open={!!trigger}>
            <PopoverAnchor virtualRef={virtualAnchorRef} />
            <textarea
              ref={textareaRef}
              id={id}
              aria-label={id && !label ? undefined : (label ?? placeholder)}
              aria-invalid={invalid || undefined}
              aria-describedby={describedBy}
              name="comment-body"
              autoComplete="off"
              value={value}
              onChange={handleChange}
              onKeyDown={handleKeyDown}
              onSelect={handleSelect}
              onBlur={handleBlur}
              onPaste={handlePaste}
              onDrop={handleDrop}
              placeholder={placeholder}
              rows={rows}
              disabled={disabled}
              autoFocus={autoFocus}
              className={cn(
                "w-full resize-y rounded-b-lg bg-transparent px-3 py-2.5 text-body text-foreground",
                "placeholder:text-(--color-fg-faint)",
                "focus:outline-none disabled:opacity-50",
              )}
            />
            <PopoverContent
              align="start"
              sideOffset={4}
              onOpenAutoFocus={(e) => e.preventDefault()}
              onInteractOutside={(e) => e.preventDefault()}
              className="w-[280px] gap-0 p-1.5 overflow-hidden data-[state=closed]:[animation-duration:0s]"
            >
              <div className="max-h-[260px] overflow-auto">
                {showSkeleton ? (
                  <div className="flex flex-col gap-0.5">
                    {Array.from({ length: 4 }).map((_, i) => (
                      <div key={i} className="flex items-center gap-2.5 px-2 py-1.5">
                        <Skeleton className="size-5 rounded-full" />
                        <Skeleton className="h-2.5 flex-1 max-w-[60%]" />
                      </div>
                    ))}
                  </div>
                ) : showEmpty ? (
                  <div className="px-2 py-4 text-center text-caption text-muted-foreground">
                    No matches
                  </div>
                ) : (
                  dropdownItems.map((item, i) => (
                    <Row
                      key={item.id}
                      item={item}
                      selected={i === selectedIdx}
                      onSelect={insertCompletion}
                    />
                  ))
                )}
              </div>
            </PopoverContent>
          </Popover>
        )}

        {mode === "preview" && (
          <div className="animate-in fade-in-0 duration-150 min-h-[80px] px-3 py-2.5">
            {hasContent ? (
              <div className="readme-prose max-w-none text-body">
                <GithubMarkdown repoContext={{ owner, repo }}>{value}</GithubMarkdown>
              </div>
            ) : (
              <p className="text-body italic text-muted-foreground">Nothing to preview.</p>
            )}
          </div>
        )}
      </div>

      {/* ── Footer ───────────────────────────────────────────────────── */}
      {onSubmit && (
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--color-border)] px-3 py-2">
          <span
            role="status"
            className={cn(
              "mr-auto select-none text-caption text-muted-foreground",
              !uploading && "hidden @min-[24rem]/compose:inline",
            )}
          >
            {uploading ? "Uploading…" : `${MOD}Enter to submit`}
          </span>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {onCancel && (
              <Button variant="ghost" size="sm" onClick={onCancel} disabled={submitPending}>
                {cancelLabel}
              </Button>
            )}
            {actions}
            <Button size="sm" disabled={!canSubmit} onClick={onSubmit} title={cannotMutateReason}>
              <Send data-icon="inline-start" />
              {submitPending ? "Submitting…" : submitLabel}
            </Button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={awaitingConsent.length > 0}
        onOpenChange={(open) => !open && setAwaitingConsent([])}
        title="Upload to a public link?"
        description="GitHut can't upload into GitHub's private storage. Anyone who gets the link can open the image, even though this repository is private."
        confirmLabel="Upload"
        onConfirm={() => {
          publicLinksAccepted.add(`${owner}/${repo}`);
          void upload(awaitingConsent);
        }}
      />
    </div>
  );
}

const MOD = navigator.platform?.includes("Mac") ? "⌘" : "Ctrl+";
