import { useQueryClient } from "@tanstack/react-query";
import {
  CheckCheck,
  CircleDot,
  CircleSlash,
  Copy,
  FileDiff,
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  GitPullRequestClosed,
  GitPullRequestDraft,
  Link,
  type LucideIcon,
} from "lucide-react";
import { useMemo } from "react";
import { toast } from "sonner";
import { useUpdateIssueState } from "@/app/features/issues/hooks";
import { issueKeys } from "@/app/features/issues/keys";
import type { RepoIssue } from "@/app/features/issues/schemas";
import { pullsKeys, useSetPrDraft, useTogglePrState } from "@/app/features/pulls/hooks";
import type { PullRequest } from "@/app/features/pulls/schemas";
import { useCanMutate } from "@/app/lib/connectivity";

type EntityCommand = {
  id: string;
  label: string;
  icon: LucideIcon;
  keywords: string[];
  disabled?: boolean;
  run: () => void;
};

const ENTITY = /^\/([^/]+)\/([^/]+)\/(pull|pr|review|issues)\/(\d+)(?:\/|$)/;

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${what} copied`);
  } catch {
    toast.error(`Couldn't copy the ${what.toLowerCase()}`);
  }
}

/**
 * Commands for the issue or pull request in the focused tab. State comes from
 * what the page already loaded, so opening the palette costs no request.
 * Merging and reviewing stay on the page: both ask for more than a yes.
 */
export function useEntityPaletteCommands(
  open: boolean,
  pathname: string,
  close: () => void,
  navigateTo: (href: string) => void,
): EntityCommand[] {
  const [, owner = "", repo = "", kind, digits] = ENTITY.exec(pathname) ?? [];
  const number = Number(digits ?? 0);
  const queryClient = useQueryClient();
  const { canMutate } = useCanMutate();
  const issueState = useUpdateIssueState(owner, repo);
  const prState = useTogglePrState(owner, repo, number);
  const prDraft = useSetPrDraft(owner, repo, number);
  const setIssue = issueState.mutate;
  const setPr = prState.mutate;
  const setDraft = prDraft.mutate;

  return useMemo(() => {
    if (!open || !kind) return [];
    const isPr = kind !== "issues";
    const base = `/${owner}/${repo}`;
    const name = `${isPr ? "pull request" : "issue"} #${number}`;
    const words = [isPr ? "pr" : "issue", String(number)];
    const then = (action: () => void) => () => {
      close();
      action();
    };
    const commands: EntityCommand[] = [
      {
        id: "entity:copy-link",
        label: `Copy link to ${name}`,
        icon: Link,
        keywords: [...words, "url", "github"],
        run: then(
          () =>
            void copy(
              `https://github.com${base}/${isPr ? "pull" : "issues"}/${number}`,
              "GitHub link",
            ),
        ),
      },
      {
        id: "entity:copy-reference",
        label: `Copy ${owner}/${repo}#${number}`,
        icon: Copy,
        keywords: [...words, "reference"],
        run: then(() => void copy(`${owner}/${repo}#${number}`, "Reference")),
      },
    ];
    if (!isPr) {
      const issue = queryClient.getQueryData<RepoIssue>(issueKeys.detail(owner, repo, number));
      if (issue) {
        const closed = issue.state === "closed";
        commands.push({
          id: closed ? "entity:reopen" : "entity:close",
          label: `${closed ? "Reopen" : "Close"} ${name}`,
          icon: closed ? CircleDot : CircleSlash,
          keywords: [...words, "state", "completed"],
          disabled: !canMutate,
          run: then(() => setIssue({ issueNumber: number, nextState: closed ? "open" : "closed" })),
        });
      }
      return commands;
    }
    for (const [path, label, icon] of [
      ["", "Conversation", GitPullRequest],
      ["/commits", "Commits", GitCommitHorizontal],
      ["/checks", "Checks", CheckCheck],
    ] as const)
      commands.push({
        id: `entity:open${path || "/conversation"}`,
        label: `${label} of ${name}`,
        icon,
        keywords: words,
        run: then(() => navigateTo(`${base}/pull/${number}${path}`)),
      });
    commands.push({
      id: "entity:open/files",
      label: `Files changed in ${name}`,
      icon: FileDiff,
      keywords: [...words, "diff", "review", "approve"],
      run: then(() => navigateTo(`${base}/review/${number}`)),
    });
    const pr = queryClient.getQueryData<PullRequest>(pullsKeys.detail(owner, repo, number));
    if (!pr) return commands;
    commands.push({
      id: "entity:copy-branch",
      label: `Copy branch name ${pr.head.ref}`,
      icon: GitBranch,
      keywords: [...words, "checkout"],
      run: then(() => void copy(pr.head.ref, "Branch name")),
    });
    if (pr.merged_at) return commands;
    const closed = pr.state === "closed";
    if (!closed)
      commands.push({
        id: pr.draft ? "entity:ready" : "entity:draft",
        label: pr.draft ? `Mark ${name} ready for review` : `Convert ${name} to draft`,
        icon: pr.draft ? GitPullRequest : GitPullRequestDraft,
        keywords: words,
        disabled: !canMutate,
        run: then(() => setDraft({ draft: !pr.draft, nodeId: pr.node_id })),
      });
    commands.push({
      id: closed ? "entity:reopen" : "entity:close",
      label: `${closed ? "Reopen" : "Close"} ${name}`,
      icon: closed ? GitPullRequest : GitPullRequestClosed,
      keywords: [...words, "state"],
      disabled: !canMutate,
      run: then(() => setPr({ state: closed ? "open" : "closed" })),
    });
    return commands;
  }, [
    open,
    kind,
    owner,
    repo,
    number,
    queryClient,
    canMutate,
    close,
    navigateTo,
    setIssue,
    setPr,
    setDraft,
  ]);
}
