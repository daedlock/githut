import {
  CircleDot,
  Code2,
  FolderKanban,
  GitCommitHorizontal,
  GitPullRequest,
  type LucideIcon,
  Play,
  Tag,
} from "lucide-react";
import { type MouseEvent, memo, useRef, useState } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/app/components/ui/tooltip";
import { breadcrumbsFor, sectionHref } from "@/app/lib/breadcrumbs";
import { cn } from "@/app/lib/cn";
import { navigateTab } from "@/app/lib/tabActions";
import type { RepoSection } from "@/app/lib/tabMeta";
import { type Island, selectedTab } from "@/app/workspace/model";

// ─── RepoNav ───────────────────────────────────────────────────────────────
//
// The repo's sections, one click apart on every repo page:
//
//   [Code]  Issues  Pull requests  Actions  Projects  Releases  Commits
//
// It keeps its place and its labels on lists, items and sub pages alike.
// Islands too narrow for every label name only the current section; the
// others are icons with tooltips. App-wide pages have no row.

const SECTIONS: readonly { id: RepoSection; label: string; icon: LucideIcon }[] = [
  { id: "code", label: "Code", icon: Code2 },
  { id: "issues", label: "Issues", icon: CircleDot },
  { id: "pulls", label: "Pull requests", icon: GitPullRequest },
  { id: "actions", label: "Actions", icon: Play },
  { id: "projects", label: "Projects", icon: FolderKanban },
  { id: "releases", label: "Releases", icon: Tag },
  { id: "commits", label: "Commits", icon: GitCommitHorizontal },
];

export const RepoNav = memo(function RepoNav({
  island,
  focused,
}: {
  island: Island;
  focused: boolean;
}) {
  const tab = selectedTab(island);
  const crumbs = breadcrumbsFor(tab.href);
  if (!crumbs) return null;
  return (
    <nav
      aria-label="Repository"
      data-link-menu="off"
      data-repo-nav
      className={cn(
        "flex h-9 shrink-0 items-center gap-0.5 overflow-x-auto px-2 text-ui text-muted-foreground transition-opacity duration-150 [scrollbar-width:none]",
        !focused && "opacity-65",
      )}
    >
      {SECTIONS.map((section) => (
        <SectionLink
          key={section.id}
          {...section}
          href={sectionHref(crumbs.repo, section.id)}
          current={section.id === crumbs.section}
          atRoot={!crumbs.item}
          onOpen={(href) => navigateTab(tab, href)}
        />
      ))}
    </nav>
  );
});

/**
 * Modified clicks keep link semantics: ⇧/⌥ are handled globally
 * (TabShortcuts), ⌘/Ctrl and middle-click go to the browser.
 */
function SectionLink({
  label,
  icon: Icon,
  href,
  current,
  atRoot,
  onOpen,
}: {
  label: string;
  icon: LucideIcon;
  href: string;
  current: boolean;
  /** On the section's own page, not on something inside it. */
  atRoot: boolean;
  onOpen: (href: string) => void;
}) {
  const text = useRef<HTMLSpanElement>(null);
  const [tip, setTip] = useState(false);
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (!current || !atRoot) onOpen(href);
  };
  return (
    // The tooltip only stands in for a hidden label.
    <Tooltip
      open={tip && !current}
      onOpenChange={(open) => setTip(open && !text.current?.offsetWidth)}
    >
      <TooltipTrigger asChild>
        <a
          href={href}
          aria-label={label}
          aria-current={current ? (atRoot ? "page" : "true") : undefined}
          onClick={onClick}
          className={cn(
            "flex h-7 min-w-8 shrink-0 items-center justify-center gap-1.5 rounded-md px-2 outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
            current && "bg-accent font-medium text-foreground hover:bg-accent",
          )}
        >
          <Icon aria-hidden className="size-3.5 shrink-0" />
          <span ref={text} className={cn("whitespace-nowrap", !current && "@max-[700px]:hidden")}>
            {label}
          </span>
        </a>
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  );
}
