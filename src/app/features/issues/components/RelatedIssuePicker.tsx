import { type ReactNode, useMemo, useState } from "react";
import { RelatedItemIcon } from "@/app/features/issues/components/RelatedItemLink";
import {
  type RelatedItem,
  relatedLabel,
  useRelatedIssueSearch,
} from "@/app/features/issues/relations";
import { SidebarPicker } from "@/app/features/pulls/components/SidebarPicker";
import { describeError } from "@/app/lib/github/errors";

const NOTHING: ReadonlySet<string> = new Set();

/**
 * Pick another issue: recent ones first, then by text, number, "owner/repo#1"
 * or a pasted address.
 */
export function RelatedIssuePicker({
  owner,
  repo,
  title,
  exclude,
  onPick,
  trigger,
  open: controlledOpen,
  onOpenChange,
}: {
  owner: string;
  repo: string;
  title: string;
  /** Node ids that make no sense here: the issue itself, ones already related. */
  exclude: readonly (string | undefined)[];
  onPick: (item: RelatedItem) => void;
  trigger?: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [text, setText] = useState("");
  const [opened, setOpened] = useState(false);
  const open = controlledOpen ?? opened;
  const search = useRelatedIssueSearch(owner, repo, text, open);
  const results = useMemo(
    () => (search.data ?? []).filter((item) => !exclude.includes(item.id)),
    [search.data, exclude],
  );
  return (
    <SidebarPicker
      title={title}
      ariaLabel={title}
      placeholder="Search issues or paste a link…"
      emptyText={
        search.isError ? `Couldn't search. ${describeError(search.error)}` : "No issues match"
      }
      items={results.map((item) => ({
        id: item.id,
        label: `${relatedLabel(item, owner, repo)} ${item.title}`,
        // GitHub did the matching; the picker's own filter should keep every result.
        description: text,
        icon: <RelatedItemIcon item={item} className="size-3.5" />,
      }))}
      selectedIds={NOTHING}
      loading={search.isLoading}
      closeOnSelect
      onQueryChange={setText}
      open={controlledOpen}
      onOpenChange={(next) => {
        setOpened(next);
        onOpenChange?.(next);
      }}
      onToggle={(id) => {
        const item = results.find((r) => r.id === id);
        if (item) onPick(item);
      }}
      trigger={trigger}
    />
  );
}
