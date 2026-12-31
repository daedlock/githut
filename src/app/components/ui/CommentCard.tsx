import { Link2, MoreHorizontal, Pencil, Quote, Trash2 } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Avatar } from "@/app/components/ui/avatar";
import { Button } from "@/app/components/ui/button";
import { ComposeBox } from "@/app/components/ui/ComposeBox";
import { Card } from "@/app/components/ui/card";
import { ConfirmDialog } from "@/app/components/ui/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu";
import { ProfileLink } from "@/app/components/user/ProfileLink";
import { ReactionsBar } from "@/app/features/issues/components/ReactionsBar";
import {
  EMPTY_MY_REACTIONS,
  type MyReactionsMap,
  type ReactionContent,
  type ReactionsMap,
} from "@/app/features/issues/schemas";
import type { MentionUser } from "@/app/hooks/useMentionSearch";
import { cn } from "@/app/lib/cn";
import { useCanMutate } from "@/app/lib/connectivity";
import { describeError } from "@/app/lib/github/errors";
import { formatFullDate, formatRelativeTime } from "@/app/lib/time";

// Re-export the self-contained compose card
export { CommentComposeCard } from "@/app/components/ui/CommentComposeCard";

/**
 * Unified comment component for:
 * - Displaying comments (issues, PRs, reviews)
 * - Composing new comments
 * - Inline replies
 */

export type CommentCardProps = {
  login: string;
  avatarUrl?: string;
  date?: string;
  isAuthor?: boolean;
  actions?: ReactNode;
  className?: string;
  inline?: boolean;
  reactions?: ReactionsMap;
  myReactions?: MyReactionsMap;
  onToggleReaction?: (content: ReactionContent, existingReactionId?: number) => void;
  /** Owner-only inline edit/delete. When `canEdit`+`rawBody`+`onSave` are
   *  provided, a 3-dots menu appears with Edit (and Delete when `onDelete`). */
  canEdit?: boolean;
  rawBody?: string;
  onSave?: (next: string) => Promise<void> | void;
  onDelete?: () => Promise<void> | void;
  participants?: MentionUser[];
  repoOwner?: string;
  repoName?: string;
  /** The comment's GitHub URL, for "Copy link". */
  url?: string;
  /** Starts a reply that quotes this comment. */
  onQuote?: () => void;
  /** More menu entries (DropdownMenuItem), e.g. hide. */
  menuItems?: ReactNode;
  /** What the person did, after their name: "commented" unless this says otherwise. */
  verb?: string;
  /** Saving nothing clears the text, e.g. an issue description. */
  allowEmptyBody?: boolean;
  /** `onSave` tells the user about its own failures. */
  reportsSaveErrors?: boolean;
  /** Why the comment is hidden; it then starts collapsed. */
  hiddenReason?: string | null;
  /** When true, the card is currently being saved (spinner state). */
  isSaving?: boolean;
};

export function CommentCardDisplay({
  login,
  avatarUrl,
  date,
  isAuthor,
  actions,
  children,
  className,
  inline = false,
  reactions,
  myReactions,
  onToggleReaction,
  canEdit,
  rawBody,
  onSave,
  onDelete,
  participants,
  repoOwner,
  repoName,
  isSaving,
  url,
  onQuote,
  menuItems,
  verb = "commented",
  allowEmptyBody,
  reportsSaveErrors,
  hiddenReason,
}: CommentCardProps & { children: ReactNode }) {
  const showReactions = !!reactions;
  const editingAvailable = !!(canEdit && onSave && repoOwner && repoName);

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(rawBody ?? "");
  const [revealed, setRevealed] = useState(false);
  const unchanged = draft.trim() === (rawBody ?? "").trim();
  const cannotSave = unchanged || (!allowEmptyBody && !draft.trim());

  // Keep draft in sync if the parent updates rawBody while we're idle
  // (e.g. cache refetch after another tab edited).
  // Effects re-run each time the tab is shown again (<Activity>), so only
  // sync on a real change; a no-op set can still re-render the card (#59).
  const synced = useRef({ rawBody, editing });
  useEffect(() => {
    if (synced.current.rawBody === rawBody && synced.current.editing === editing) return;
    synced.current = { rawBody, editing };
    if (!editing) setDraft(rawBody ?? "");
  }, [rawBody, editing]);

  function startEdit() {
    setDraft(rawBody ?? "");
    setEditing(true);
  }

  function cancelEdit() {
    setEditing(false);
  }

  function commit() {
    if (!onSave) return;
    const next = draft.trim();
    if (cannotSave) {
      setEditing(false);
      return;
    }
    // The mutation's onMutate writes the new body to the cache synchronously,
    // so closing the editor at once reveals the updated content. A failure
    // rolls the cache back and reopens the editor with what was typed.
    setEditing(false);
    void (async () => {
      try {
        await onSave(next);
      } catch (error) {
        synced.current = { rawBody: synced.current.rawBody, editing: true };
        setDraft(next);
        setEditing(true);
        if (!reportsSaveErrors) toast.error(`Couldn't save the comment. ${describeError(error)}`);
      }
    })();
  }

  const menuButton =
    editingAvailable || url || onQuote || menuItems ? (
      <CommentMenu
        onEdit={editingAvailable ? startEdit : undefined}
        onDelete={editingAvailable ? onDelete : undefined}
        onQuote={onQuote}
        url={url}
        disabled={isSaving}
      >
        {menuItems}
      </CommentMenu>
    ) : null;

  // ── Inline variant (review threads, compact contexts) ──────────────────
  if (inline) {
    return (
      <div className={cn("flex gap-2.5", className)}>
        <Avatar login={login} avatarUrl={avatarUrl} size="sm" className="flex-shrink-0 mt-0.5" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <CommentAuthor login={login} />
            {isAuthor && (
              <span className="rounded bg-muted px-1 py-0.5 text-micro font-medium text-muted-foreground">
                Author
              </span>
            )}
            {date && (
              <time
                dateTime={date}
                title={formatFullDate(date)}
                className="text-caption text-muted-foreground"
              >
                {formatRelativeTime(date)}
              </time>
            )}
            {actions}
            {menuButton && <div className="ml-auto">{menuButton}</div>}
          </div>
          <BodySwap
            editing={editing}
            display={<div className="mt-1 text-body">{children}</div>}
            editor={
              editingAvailable && (
                <div className="mt-1.5">
                  <ComposeBox
                    owner={repoOwner!}
                    repo={repoName!}
                    value={draft}
                    onChange={setDraft}
                    onSubmit={commit}
                    onCancel={cancelEdit}
                    submitLabel="Save"
                    submitPending={isSaving}
                    submitDisabled={cannotSave}
                    allowEmpty={allowEmptyBody}
                    rows={4}
                    autoFocus
                    participants={participants}
                  />
                </div>
              )
            }
          />
          {!editing && showReactions && (
            <ReactionsBar
              reactions={reactions}
              myReactions={myReactions ?? EMPTY_MY_REACTIONS}
              onToggle={onToggleReaction}
              className="mt-1.5 border-t-0 pt-0"
            />
          )}
        </div>
      </div>
    );
  }

  const collapsed = !!hiddenReason && !revealed && !editing;

  // ── Carded variant (default — issues, PR conversation, reviews) ─────────
  return (
    <Card variant="muted" className={cn("@container/comment overflow-hidden", className)}>
      <div
        className={cn(
          "flex items-center gap-2 bg-muted/50 px-4 py-2",
          !collapsed && "border-b border-border/50",
        )}
      >
        <Avatar login={login} avatarUrl={avatarUrl} size="sm" />
        <CommentAuthor login={login} />
        {isAuthor && (
          <span className="rounded bg-background px-1.5 py-0.5 text-micro font-medium text-muted-foreground">
            Author
          </span>
        )}
        {date && (
          <>
            <span className="hidden text-caption text-muted-foreground @min-[24rem]/comment:inline">
              {verb}
            </span>
            <time
              dateTime={date}
              title={formatFullDate(date)}
              className="shrink-0 text-caption text-muted-foreground"
            >
              {formatRelativeTime(date)}
            </time>
          </>
        )}
        {hiddenReason && (
          <span className="truncate text-caption text-(--color-fg-faint)">
            Hidden as {hiddenReason.replace(/[_-]/g, " ").toLowerCase()}
          </span>
        )}
        {(actions || menuButton || hiddenReason) && (
          <div className="ml-auto flex shrink-0 items-center gap-1">
            {hiddenReason && (
              <Button
                variant="ghost"
                size="xs"
                aria-expanded={!collapsed}
                onClick={() => setRevealed(collapsed)}
              >
                {collapsed ? "Show" : "Collapse"}
              </Button>
            )}
            {actions}
            {menuButton}
          </div>
        )}
      </div>
      {!collapsed && (
        <BodySwap
          editing={editing}
          display={
            <div className="p-4">
              {children}
              {showReactions && (
                <ReactionsBar
                  reactions={reactions}
                  myReactions={myReactions ?? EMPTY_MY_REACTIONS}
                  onToggle={onToggleReaction}
                />
              )}
            </div>
          }
          editor={
            editingAvailable && (
              <div className="p-3">
                <ComposeBox
                  owner={repoOwner!}
                  repo={repoName!}
                  value={draft}
                  onChange={setDraft}
                  onSubmit={commit}
                  onCancel={cancelEdit}
                  submitLabel="Save"
                  submitPending={isSaving}
                  submitDisabled={cannotSave}
                  allowEmpty={allowEmptyBody}
                  rows={5}
                  autoFocus
                  participants={participants}
                />
              </div>
            )
          }
        />
      )}
    </Card>
  );
}

function CommentAuthor({ login }: { login: string }) {
  const className = "min-w-0 truncate text-caption font-medium text-foreground";
  // Deleted accounts have no profile to open.
  return login === "ghost" ? (
    <span className={className}>{login}</span>
  ) : (
    <ProfileLink login={login} className={className} />
  );
}

// ─── Body swap (display ↔ edit) ──────────────────────────────────────────
//
// Instant swap. Animating the height change collides with optimistic cache
// updates (a new comment added to a list, an edited body that changed length)
// and produces a visible layout spring. Plain conditional render.

function BodySwap({
  editing,
  display,
  editor,
}: {
  editing: boolean;
  display: ReactNode;
  editor: ReactNode;
}) {
  return <div className="relative">{editing ? editor : display}</div>;
}

// ─── 3-dot menu ──────────────────────────────────────────────────────────

function CommentMenu({
  onEdit,
  onDelete,
  onQuote,
  url,
  disabled,
  children,
}: {
  onEdit?: () => void;
  onDelete?: () => Promise<void> | void;
  onQuote?: () => void;
  url?: string;
  disabled?: boolean;
  children?: ReactNode;
}) {
  const { canMutate } = useCanMutate();
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-xs"
            disabled={disabled}
            aria-label="Comment actions"
            className="text-muted-foreground"
          >
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" sideOffset={4} className="min-w-[160px]">
          {url && (
            <DropdownMenuItem
              onSelect={() =>
                void navigator.clipboard.writeText(url).then(() => toast.success("Link copied"))
              }
            >
              <Link2 />
              Copy link
            </DropdownMenuItem>
          )}
          {onQuote && (
            <DropdownMenuItem disabled={!canMutate} onSelect={onQuote}>
              <Quote />
              Quote reply
            </DropdownMenuItem>
          )}
          {onEdit && (
            <DropdownMenuItem disabled={!canMutate} onSelect={onEdit}>
              <Pencil />
              Edit
            </DropdownMenuItem>
          )}
          {children}
          {onDelete && (
            <DropdownMenuItem
              variant="destructive"
              disabled={!canMutate}
              onSelect={() => setConfirmingDelete(true)}
            >
              <Trash2 />
              Delete
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {onDelete && (
        <ConfirmDialog
          open={confirmingDelete}
          onOpenChange={setConfirmingDelete}
          title="Delete this comment?"
          description="It's removed from GitHub for everyone and can't be restored."
          confirmLabel="Delete"
          destructive
          onConfirm={onDelete}
        />
      )}
    </>
  );
}

/**
 * CommentCard.Reply — Compact inline reply composer.
 */
export function CommentCardReply({
  login,
  avatarUrl,
  placeholder = "Reply…",
  submitLabel = "Reply",
  value,
  onChange,
  onSubmit,
  onCancel,
  isPending,
  className,
}: CommentCardProps & {
  placeholder?: string;
  submitLabel?: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
  isPending?: boolean;
}) {
  const { canMutate, reason } = useCanMutate();
  return (
    <div className={cn("flex gap-2.5", className)}>
      <Avatar login={login} avatarUrl={avatarUrl} size="sm" className="flex-shrink-0 mt-1" />
      <div className="min-w-0 flex-1">
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          rows={2}
          className={cn(
            "w-full resize-none rounded-lg border border-input bg-background p-2.5",
            "text-body text-foreground placeholder:text-muted-foreground",
            "focus:outline-none focus:ring-2 focus:ring-ring/40",
          )}
          disabled={isPending}
          autoFocus
        />
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onCancel} disabled={isPending}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={!value.trim() || isPending || !canMutate}
            title={reason}
            onClick={onSubmit}
          >
            {isPending ? "Submitting…" : submitLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * CommentThread — Container for a thread of comments.
 */
export function CommentThread({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={cn("flex flex-col divide-y divide-border", className)}>{children}</div>;
}
