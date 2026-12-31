import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  CheckCircle2,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleSlash,
  Loader2,
  type LucideIcon,
  Tag,
  UserRound,
  X,
} from "lucide-react";
import { type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/app/components/ui/button";
import { Checkbox } from "@/app/components/ui/checkbox";
import { Kbd } from "@/app/components/ui/kbd";
import { Separator } from "@/app/components/ui/separator";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/app/components/ui/tooltip";
import { PrStateIcon } from "@/app/features/pulls/components/PrStatePill";
import { type PickerItem, SidebarPicker } from "@/app/features/pulls/components/SidebarPicker";
import {
  type BulkItem,
  type BulkStatus,
  type Coverage,
  coverage,
  sameLogin,
} from "@/app/features/repo/bulkSelection";
import { useBulkContext, useSelection } from "@/app/features/repo/components/BulkSelection";
import { useKeybindings } from "@/app/hooks/useKeybindings";
import { cn } from "@/app/lib/cn";
import { useCanMutate } from "@/app/lib/connectivity";
import { EASE } from "@/app/lib/motion";

// ─── Floating bulk action bar ──────────────────────────────────────────────
//
//   [▣ 3 selected] │ ◌ Status  ⌗ Labels  ◯ Assignees │ ✕
//
// Pickers are the same SidebarPicker the detail pages use, with a dash for
// values only some of the selection has. Choosing a value applies it to the
// whole selection; choosing a fully-applied label or assignee removes it.
// Results surface in a notice above the bar, with undo or a targeted retry.

type PickerId = "status" | "labels" | "assignees";

const ISSUE_STATUSES: { value: BulkStatus; label: string; icon: ReactNode }[] = [
  { value: "open", label: "Open", icon: <CircleDot className="size-4 text-(--color-success)" /> },
  {
    value: "closed",
    label: "Closed",
    icon: <CheckCircle2 className="size-4 text-(--color-fg-faint)" />,
  },
  {
    value: "not_planned",
    label: "Closed as not planned",
    icon: <CircleSlash className="size-4 text-(--color-fg-faint)" />,
  },
];

const PULL_STATUSES: { value: BulkStatus; label: string; icon: ReactNode }[] = [
  { value: "open", label: "Open", icon: <PrStateIcon state="open" /> },
  { value: "closed", label: "Closed", icon: <PrStateIcon state="closed" /> },
];

/** What a result notice shows; `action` is Undo or a targeted Retry. */
export type BarNotice = {
  id: number | string;
  tone: "success" | "error";
  message: string;
  detail?: string;
  /** What went wrong row by row, folded away until asked for. */
  rows?: { number: number; message: string }[];
  action?: { label: string; run: () => void; needsWrite?: boolean };
};

/**
 * The floating bar shell for any `SelectionRoot` list: master checkbox and
 * count, the list's own actions, clear, and a result notice stacked above.
 */
export function FloatingActionBar({
  label,
  pending,
  notice,
  onDismiss,
  children,
  anchorRef,
}: {
  label: string;
  pending: boolean;
  notice: BarNotice | null;
  onDismiss: () => void;
  children: ReactNode;
  /** Centre on this element (e.g. a canvas beside a docked panel) instead of the viewport. */
  anchorRef?: RefObject<HTMLElement | null>;
}) {
  const { selected } = useSelection();
  const anchor = useAnchorSpan(anchorRef);
  const reduced = useReducedMotion();
  const hidden = { opacity: 0, y: reduced ? 0 : 8, scale: reduced ? 1 : 0.98 };
  const presence = {
    layout: !reduced,
    initial: hidden,
    animate: { opacity: 1, y: 0, scale: 1 },
    exit: hidden,
    transition: { duration: 0.16, ease: EASE },
    className: "max-w-full",
  };
  // Exiting children keep the props they last rendered with, so the bar and
  // notice animate out showing what they showed, not an emptied state.
  return (
    <TooltipProvider delayDuration={500}>
      <div
        data-bulk-bar={selected.size > 0 || notice ? "" : undefined}
        className={cn(
          "pointer-events-none fixed bottom-[max(1.5rem,env(safe-area-inset-bottom))] z-40 flex flex-col items-center gap-2 px-4",
          !anchor && "inset-x-0",
        )}
        style={anchor ? { left: anchor.left, width: anchor.width } : undefined}
      >
        <AnimatePresence mode="popLayout">
          {notice && (
            <motion.div key={`notice-${notice.id}`} {...presence}>
              <Notice notice={notice} onDismiss={onDismiss} />
            </motion.div>
          )}
          {selected.size > 0 && (
            <motion.div key="toolbar" {...presence}>
              <Toolbar label={label} count={selected.size} pending={pending}>
                {children}
              </Toolbar>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </TooltipProvider>
  );
}

export function BulkActionBar() {
  const { notice, pending, undo, retry, dismiss } = useBulkContext();
  const shown: BarNotice | null = notice && {
    id: notice.id,
    tone: notice.tone,
    message: notice.message,
    detail: notice.tone === "error" ? notice.detail : undefined,
    rows: notice.tone === "error" ? notice.rows : undefined,
    action:
      notice.tone === "error"
        ? { label: "Retry", run: retry, needsWrite: true }
        : notice.undo
          ? { label: "Undo", run: undo, needsWrite: true }
          : undefined,
  };
  return (
    <FloatingActionBar label="Bulk actions" pending={pending} notice={shown} onDismiss={dismiss}>
      <IssueActions />
    </FloatingActionBar>
  );
}

const surface =
  "pointer-events-auto max-w-full rounded-xl bg-popover text-popover-foreground shadow-lg ring-1 ring-foreground/10";

function Toolbar({
  label,
  count,
  pending,
  children,
}: {
  label: string;
  count: number;
  pending: boolean;
  children: ReactNode;
}) {
  const { visibleCount, selectAll, clear } = useSelection();
  const all = count >= visibleCount;

  return (
    <div role="toolbar" aria-label={label} className={cn(surface, "flex h-11 items-center p-1.5")}>
      <div className="flex h-8 shrink-0 items-center gap-2.5 pr-2 pl-2.5 max-sm:gap-2 max-sm:pr-1 max-sm:pl-1.5">
        {pending ? (
          // Same footprint as the checkbox, so the bar never shifts while saving.
          <span
            role="status"
            aria-label="Saving changes"
            className="flex size-4 items-center justify-center"
          >
            <Loader2 aria-hidden className="size-3.5 animate-spin text-muted-foreground" />
          </span>
        ) : (
          <Checkbox
            checked={all ? true : "indeterminate"}
            onCheckedChange={() => (all ? clear() : selectAll())}
            aria-label={all ? "Deselect all" : `Select all ${visibleCount}`}
          />
        )}
        <span className="whitespace-nowrap text-ui font-medium tabular-nums text-foreground">
          {count}
          <span className="max-sm:sr-only"> selected</span>
        </span>
      </div>
      <Separator orientation="vertical" className="mx-1 h-4 w-px" />
      {/* Narrow screens: actions scroll; the count and × stay put. */}
      <div className="flex min-w-0 items-center overflow-x-auto [scrollbar-width:none]">
        {children}
      </div>
      <Separator orientation="vertical" className="mx-1 h-4 w-px" />
      <Hint label="Clear selection" shortcut="Esc">
        <Button variant="ghost" size="icon-sm" aria-label="Clear selection" onClick={clear}>
          <X />
        </Button>
      </Hint>
    </div>
  );
}

function IssueActions() {
  const [picker, setPicker] = useState<PickerId | null>(null);
  useKeybindings(
    useMemo(
      () => ({
        s: () => setPicker("status"),
        l: () => setPicker("labels"),
        a: () => setPicker("assignees"),
      }),
      [],
    ),
  );
  const pickerProps = (id: PickerId) => ({
    open: picker === id,
    onOpenChange: (open: boolean) => setPicker(open ? id : null),
  });
  return (
    <>
      <StatusPicker {...pickerProps("status")} />
      <LabelsPicker {...pickerProps("labels")} />
      <AssigneesPicker {...pickerProps("assignees")} />
    </>
  );
}

/** A ghost `size="sm"` bar action with a tooltip; icon-only below `sm`. */
export function BarAction({
  icon: Icon,
  label,
  hint,
  shortcut,
  disabled,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  hint?: string;
  shortcut?: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <Hint label={hint ?? label} shortcut={disabled ? undefined : shortcut}>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          aria-label={label}
          aria-keyshortcuts={shortcut}
          disabled={disabled}
          className="max-sm:w-8 max-sm:px-0"
          onClick={onClick}
        >
          <Icon data-icon="inline-start" aria-hidden />
          <span className="max-sm:sr-only">{label}</span>
        </Button>
      </TooltipTrigger>
    </Hint>
  );
}

// ─── Pickers ───────────────────────────────────────────────────────────────

type ControlledPicker = { open: boolean; onOpenChange: (open: boolean) => void };

function idsWith(values: readonly string[], cover: (value: string) => Coverage, want: Coverage) {
  return new Set(values.filter((value) => cover(value) === want));
}

function StatusPicker(props: ControlledPicker) {
  const { kind, selectedItems, apply } = useBulkContext();
  // Merged pull requests are final; status changes skip them.
  const eligible = selectedItems.filter((item) => !item.merged);
  const statuses = kind === "issues" ? ISSUE_STATUSES : PULL_STATUSES;
  const cover = (value: string) => coverage(eligible, (item) => item.status === value);
  const values = statuses.map((status) => status.value);
  return (
    <ActionPicker
      {...props}
      id="status"
      icon={CircleDashed}
      label="Status"
      hint="Change status"
      shortcut="S"
      disabled={eligible.length === 0}
      disabledHint="Merged pull requests can't change status"
      placeholder="Change status…"
      items={statuses.map((status) => ({
        id: status.value,
        label: status.label,
        icon: status.icon,
      }))}
      selectedIds={idsWith(values, cover, "all")}
      mixedIds={idsWith(values, cover, "some")}
      closeOnSelect
      onToggle={(value) => apply({ type: "status", value: value as BulkStatus })}
    />
  );
}

function LabelsPicker(props: ControlledPicker) {
  const { selectedItems, labels, labelsLoading, apply } = useBulkContext();
  const items = useMemo<PickerItem[]>(() => {
    const known = labels.map((label) => ({
      id: label.name,
      label: label.name,
      color: label.color,
    }));
    const extra = [...new Set(selectedItems.flatMap((item) => item.labels))]
      .filter((name) => !labels.some((label) => label.name === name))
      .map((name) => ({ id: name, label: name, color: "d4d4d8" }));
    return [...known, ...extra];
  }, [labels, selectedItems]);
  const cover = (name: string) => coverage(selectedItems, (item) => item.labels.includes(name));
  const values = items.map((item) => item.id);
  return (
    <ActionPicker
      {...props}
      id="labels"
      icon={Tag}
      label="Labels"
      hint="Add or remove labels"
      shortcut="L"
      placeholder="Add or remove labels…"
      emptyText="No labels"
      loading={labelsLoading}
      items={items}
      selectedIds={idsWith(values, cover, "all")}
      mixedIds={idsWith(values, cover, "some")}
      onToggle={(name) => apply({ type: "label", value: name, add: cover(name) !== "all" })}
    />
  );
}

function AssigneesPicker(props: ControlledPicker) {
  const { selectedItems, users, usersLoading, apply } = useBulkContext();
  const items = useMemo<PickerItem[]>(() => {
    const known = users.map((user) => ({
      id: user.login,
      label: user.login,
      avatarUrl: user.avatar_url,
    }));
    const extra = [...new Set(selectedItems.flatMap((item) => item.assignees))]
      .filter((login) => !users.some((user) => sameLogin(user.login, login)))
      .map((login) => ({ id: login, label: login }));
    return [...known, ...extra];
  }, [users, selectedItems]);
  const has = (item: BulkItem, login: string) =>
    item.assignees.some((assignee) => sameLogin(assignee, login));
  const cover = (login: string) => coverage(selectedItems, (item) => has(item, login));
  const values = items.map((item) => item.id);
  return (
    <ActionPicker
      {...props}
      id="assignees"
      icon={UserRound}
      label="Assignees"
      hint="Assign or unassign"
      shortcut="A"
      placeholder="Assign to…"
      emptyText="No one can be assigned here"
      loading={usersLoading}
      items={items}
      selectedIds={idsWith(values, cover, "all")}
      mixedIds={idsWith(values, cover, "some")}
      onToggle={(login) => apply({ type: "assignee", value: login, add: cover(login) !== "all" })}
    />
  );
}

function ActionPicker({
  id,
  icon: Icon,
  label,
  hint,
  shortcut,
  disabled,
  disabledHint,
  open,
  onOpenChange,
  placeholder,
  emptyText,
  loading,
  items,
  selectedIds,
  mixedIds,
  closeOnSelect,
  onToggle,
}: ControlledPicker & {
  id: PickerId;
  icon: LucideIcon;
  label: string;
  hint: string;
  shortcut: string;
  disabled?: boolean;
  disabledHint?: string;
  placeholder: string;
  emptyText?: string;
  loading?: boolean;
  items: PickerItem[];
  selectedIds: ReadonlySet<string>;
  mixedIds: ReadonlySet<string>;
  closeOnSelect?: boolean;
  onToggle: (id: string) => void;
}) {
  const { canMutate, reason } = useCanMutate();
  const unavailable = disabled || !canMutate;
  return (
    <Hint
      label={reason ?? (disabled && disabledHint ? disabledHint : hint)}
      shortcut={unavailable ? undefined : shortcut}
      suppressed={open}
    >
      <SidebarPicker
        title={label}
        ariaLabel={label}
        open={open && !unavailable}
        disabled={unavailable}
        onOpenChange={onOpenChange}
        side="top"
        align="center"
        placeholder={placeholder}
        emptyText={emptyText}
        loading={loading}
        items={items}
        selectedIds={selectedIds}
        mixedIds={mixedIds}
        closeOnSelect={closeOnSelect}
        onToggle={(value) => onToggle(value)}
        trigger={
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              data-bulk-action={id}
              aria-label={label}
              aria-keyshortcuts={shortcut}
              aria-disabled={disabled || undefined}
              disabled={!canMutate}
              className="aria-disabled:pointer-events-auto aria-disabled:cursor-not-allowed aria-disabled:opacity-50 max-sm:w-8 max-sm:px-0"
              onClick={(event) => {
                if (unavailable) event.preventDefault();
              }}
            >
              <Icon data-icon="inline-start" aria-hidden />
              <span className="max-sm:sr-only">{label}</span>
            </Button>
          </TooltipTrigger>
        }
      />
    </Hint>
  );
}

// ─── Tooltip with shortcut ─────────────────────────────────────────────────

function Hint({
  label,
  shortcut,
  suppressed = false,
  children,
}: {
  label: string;
  shortcut?: string;
  suppressed?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  // Closing a picker returns focus to its trigger; don't greet that with a tooltip.
  const quietUntil = useRef(0);
  useEffect(() => {
    if (!suppressed) quietUntil.current = Date.now() + 300;
  }, [suppressed]);
  return (
    <Tooltip
      open={open && !suppressed}
      onOpenChange={(next) => setOpen(next && Date.now() > quietUntil.current)}
    >
      {children}
      <TooltipContent side="top" sideOffset={10}>
        {label}
        {shortcut && <Kbd>{shortcut}</Kbd>}
      </TooltipContent>
    </Tooltip>
  );
}

// ─── Result notice ─────────────────────────────────────────────────────────

function Notice({ notice, onDismiss }: { notice: BarNotice; onDismiss: () => void }) {
  const { canMutate, reason } = useCanMutate();
  const { tone, action, rows = [] } = notice;
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (tone !== "success") return;
    const timer = setTimeout(onDismiss, 6000);
    return () => clearTimeout(timer);
  }, [tone, onDismiss]);
  const error = tone === "error";
  const blocked = !!action?.needsWrite && !canMutate;
  return (
    <div role={error ? "alert" : "status"} className={cn(surface, "overflow-hidden")}>
      <div className="flex h-10 items-center gap-2.5 pr-1.5 pl-3">
        {error ? (
          <CircleAlert aria-hidden className="size-4 shrink-0 text-destructive" />
        ) : (
          <CircleCheck aria-hidden className="size-4 shrink-0 text-(--color-success)" />
        )}
        <p className="min-w-0 truncate text-ui text-foreground">
          <span>{notice.message}</span>
          {error && notice.detail && (
            <span className="text-muted-foreground"> · {notice.detail}</span>
          )}
        </p>
        <div className="flex shrink-0 items-center gap-0.5">
          {rows.length > 0 && (
            <Button
              variant="ghost"
              size="xs"
              aria-expanded={expanded}
              onClick={() => setExpanded((value) => !value)}
            >
              {expanded ? "Hide details" : "Details"}
            </Button>
          )}
          {action && (
            <Button
              variant="ghost"
              size="xs"
              className="text-foreground"
              onClick={action.run}
              disabled={blocked}
              title={blocked ? reason : undefined}
            >
              {action.label}
            </Button>
          )}
          <Button variant="ghost" size="icon-xs" aria-label="Dismiss" onClick={onDismiss}>
            <X />
          </Button>
        </div>
      </div>
      {expanded && rows.length > 0 && (
        <ul className="flex max-h-48 max-w-sm flex-col gap-1 overflow-y-auto border-t border-border px-3 py-2">
          {rows.map((row) => (
            <li key={row.number} className="flex gap-2 text-ui">
              <span className="font-mono text-muted-foreground">#{row.number}</span>
              <span className="min-w-0 text-foreground">{row.message}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The horizontal span of an element, tracked through resizes. */
function useAnchorSpan(ref: RefObject<HTMLElement | null> | undefined) {
  const [span, setSpan] = useState<{ left: number; width: number } | null>(null);
  useEffect(() => {
    const el = ref?.current;
    if (!el) return;
    const update = () => {
      const r = el.getBoundingClientRect();
      setSpan((s) =>
        s && s.left === r.left && s.width === r.width ? s : { left: r.left, width: r.width },
      );
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    window.addEventListener("resize", update);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [ref]);
  return ref ? span : null;
}
