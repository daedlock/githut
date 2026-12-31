import { Building2, ExternalLink } from "lucide-react";
import { useEffect } from "react";
import { toast } from "sonner";
import { Button } from "@/app/components/ui/button";
import { type OrgAccessIssue, orgAccessIssue } from "@/app/lib/orgAccess";
import { queryClient } from "@/app/lib/query";

/**
 * Pages say why a read failed; this adds the way to fix it when an
 * organization is what's in the way, whichever page asked.
 */
export function OrgAccessNotice() {
  useEffect(() => {
    // Once per organization: polling a page would otherwise repeat it.
    const shown = new Set<string>();
    const check = (error: unknown) => {
      const issue = error ? orgAccessIssue(error) : null;
      const key = issue && `org-access:${issue.kind}:${issue.org ?? ""}`;
      if (!key || shown.has(key)) return;
      shown.add(key);
      toast.custom(() => <OrgAccessToast id={key} issue={issue} />, {
        id: key,
        duration: Number.POSITIVE_INFINITY,
        position: "top-center",
      });
    };
    const stopQueries = queryClient.getQueryCache().subscribe((event) => {
      if (event.type === "updated" && event.action.type === "error") check(event.action.error);
    });
    const stopMutations = queryClient.getMutationCache().subscribe((event) => {
      if (event.type === "updated" && event.action.type === "error") check(event.action.error);
    });
    return () => {
      stopQueries();
      stopMutations();
    };
  }, []);
  return null;
}

function OrgAccessToast({ id, issue }: { id: string; issue: OrgAccessIssue }) {
  const org = issue.org ?? "This organization";
  const retry = () => {
    toast.dismiss(id);
    void queryClient.refetchQueries({
      type: "active",
      predicate: (query) => query.state.status === "error",
    });
  };
  // Without a link from GitHub, its page for GitHut lists every organization.
  const href = issue.url ?? "/api/auth/manage";
  return (
    <div
      role="alert"
      className="flex w-full min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-popover py-2 pr-2 pl-3 font-sans shadow-lg ring-1 ring-foreground/10"
    >
      <Building2 aria-hidden className="size-4 shrink-0 text-(--color-warning)" />
      <p className="min-w-0 flex-1 basis-56 text-ui text-muted-foreground">
        <span className="font-medium text-foreground">
          {issue.kind === "sso" ? `${org} needs single sign-on.` : `${org} hasn't approved GitHut.`}
        </span>{" "}
        {issue.kind === "sso"
          ? "Authorize GitHut for it on GitHub, then try again."
          : "Request access on GitHub. An owner has to approve it."}
      </p>
      <span className="ml-auto flex shrink-0 items-center gap-1.5">
        <Button size="sm" variant="ghost" onClick={retry}>
          Try again
        </Button>
        <Button asChild size="sm">
          <a href={href} target="_blank" rel="noreferrer">
            {issue.kind === "sso" ? "Authorize" : "Request access"}
            <ExternalLink data-icon="inline-end" />
          </a>
        </Button>
        <Button size="sm" variant="ghost" onClick={() => toast.dismiss(id)}>
          Dismiss
        </Button>
      </span>
    </div>
  );
}
