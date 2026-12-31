import { Link } from "@tanstack/react-router";
import { ExternalLink } from "lucide-react";
import type { ReactNode } from "react";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import { useRepo } from "@/app/hooks/useRepo";
import { cn } from "@/app/lib/cn";
import type { RunsSearch } from "../lib/runFilters";
import type { Workflow } from "../schemas";
import { QueryError } from "./Notice";

/** What GitHut doesn't manage itself, and where GitHub does. */
export function settingsLinks(owner: string, repo: string) {
  const settings = `https://github.com/${owner}/${repo}/settings`;
  return [
    { label: "Runners", href: `${settings}/actions/runners` },
    { label: "Secrets", href: `${settings}/secrets/actions` },
    { label: "Variables", href: `${settings}/variables/actions` },
    { label: "Actions settings", href: `${settings}/actions` },
  ];
}

/** GitHub shows these pages to admins only. */
export const useSettingsLinks = (owner: string, repo: string) =>
  useRepo(owner, repo).data?.permissions?.admin ? settingsLinks(owner, repo) : [];

export const sortWorkflows = (workflows: Workflow[]) =>
  workflows.toSorted(
    (a, b) =>
      Number(a.state !== "active") - Number(b.state !== "active") || a.name.localeCompare(b.name),
  );

const row =
  "flex h-8 items-center gap-2 rounded-md px-2 text-ui outline-none hover:bg-muted focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring";

export function WorkflowSidebar({
  owner,
  repo,
  workflows,
  error,
  onRetry,
  search,
}: {
  owner: string;
  repo: string;
  workflows: Workflow[] | undefined;
  error: unknown;
  onRetry: () => void;
  search: RunsSearch;
}) {
  const links = useSettingsLinks(owner, repo);
  const item = (label: string, to: RunsSearch, active: boolean, disabled = false) => (
    <Link
      key={to.workflow ?? label}
      to="/$owner/$repo/actions"
      params={{ owner, repo }}
      search={to}
      aria-current={active ? "page" : undefined}
      title={label}
      className={cn(
        row,
        active && "bg-accent font-medium hover:bg-accent",
        disabled && "text-muted-foreground",
      )}
    >
      <span className="min-w-0 truncate">{label}</span>
      {disabled ? <span className="ml-auto shrink-0 text-caption">Off</span> : null}
    </Link>
  );
  return (
    <nav aria-label="Workflows" className="flex flex-col gap-6">
      <Section title="Workflows">
        {item("All workflows", {}, !search.workflow && !search.view)}
        {workflows
          ? sortWorkflows(workflows).map((w) =>
              item(w.name, { workflow: w.id }, search.workflow === w.id, w.state !== "active"),
            )
          : null}
        {error ? (
          <QueryError title="Couldn't load the workflows." error={error} onRetry={onRetry} />
        ) : workflows ? null : (
          <SkeletonGroup label="Loading workflows" className="flex flex-col gap-4 px-2 py-2">
            {[62, 78, 54, 72].map((w) => (
              <Skeleton key={w} className="h-4" style={{ width: `${w}%` }} />
            ))}
          </SkeletonGroup>
        )}
      </Section>
      <Section title="Manage">
        {item("Caches", { view: "caches" }, search.view === "caches")}
        {links.map((link) => (
          <a
            key={link.label}
            href={link.href}
            target="_blank"
            rel="noreferrer"
            title={`${link.label} on GitHub`}
            className={cn(row, "text-muted-foreground")}
          >
            {link.label}
            <ExternalLink className="ml-auto size-3 shrink-0" aria-label="Opens GitHub" />
          </a>
        ))}
      </Section>
    </nav>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-0.5">
      <h2 className="px-2 pb-1 text-caption text-muted-foreground">{title}</h2>
      {children}
    </section>
  );
}
