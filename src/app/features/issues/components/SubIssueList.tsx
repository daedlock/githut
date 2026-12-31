import { Plus, X } from "lucide-react";
import { Button } from "@/app/components/ui/button";
import { Progress } from "@/app/components/ui/progress";
import { AddSubIssue } from "@/app/features/issues/components/IssueProperties";
import { RelatedItemIcon, RelatedItemLink } from "@/app/features/issues/components/RelatedItemLink";
import { type IssueMeta, useRelateIssue } from "@/app/features/issues/meta";
import { TipButton } from "@/app/features/pulls/components/TipButton";
import { useCanMutate } from "@/app/lib/connectivity";

/** An issue's sub-issues and how many are done, under its description. */
export function SubIssueList({
  owner,
  repo,
  number,
  meta,
  canEdit,
}: {
  owner: string;
  repo: string;
  number: number;
  meta: IssueMeta;
  canEdit: boolean;
}) {
  const relate = useRelateIssue(owner, repo, number);
  const { canMutate, reason } = useCanMutate();
  const { subIssues, subIssuesTotal: total, subIssuesDone: done } = meta;
  const unseen = total - subIssues.length;
  return (
    <section
      aria-label="Sub-issues"
      className="relative overflow-hidden rounded-lg bg-muted text-ui"
    >
      <div className="flex min-h-10 items-center gap-3 border-b border-border/50 px-4">
        <h2 className="font-medium text-foreground">Sub-issues</h2>
        <span className="font-mono text-caption tabular-nums text-muted-foreground">
          {done}/{total}
        </span>
        <Progress
          aria-label={`${done} of ${total} sub-issues closed`}
          value={total ? (done / total) * 100 : 0}
          className="w-20"
        />
        {canEdit && (
          <div className="ml-auto">
            <AddSubIssue owner={owner} repo={repo} number={number} meta={meta}>
              <Button variant="ghost" size="xs" disabled={!canMutate} title={reason}>
                <Plus data-icon="inline-start" />
                Add
              </Button>
            </AddSubIssue>
          </div>
        )}
      </div>
      <ul className="flex flex-col p-1">
        {subIssues.map((item) => (
          <li
            key={item.id}
            className="group/sub flex min-h-8 items-center gap-2 rounded-md px-3 py-1 hover:bg-accent"
          >
            <RelatedItemIcon item={item} className="size-3.5" />
            <span className="min-w-0 flex-1">
              <RelatedItemLink item={item} owner={owner} repo={repo} className="font-normal" />
            </span>
            {canEdit && (
              <TipButton
                icon={X}
                label={`Remove #${item.number} from sub-issues`}
                disabled={!canMutate}
                onClick={() => relate.mutate({ relation: "sub-issue", item, added: false })}
                className="text-muted-foreground opacity-0 group-focus-within/sub:opacity-100 group-hover/sub:opacity-100 [@media(hover:none)]:opacity-100"
              />
            )}
          </li>
        ))}
      </ul>
      {unseen > 0 && (
        <p className="px-4 pb-2.5 text-caption text-muted-foreground">
          {unseen} more {unseen === 1 ? "isn't" : "aren't"} shown here.
        </p>
      )}
    </section>
  );
}
