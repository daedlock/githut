import type { LucideIcon } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import { Button } from "@/app/components/ui/button";
import { cn } from "@/app/lib/cn";

export type SubTab = {
  key: string;
  label: ReactNode;
  icon?: LucideIcon;
  count?: number;
  /** The 6px warning draft dot (unsaved local changes). */
  dot?: boolean;
  active: boolean;
  /** A router <Link> (or <a>) rendered through Button asChild. */
  link: (children: ReactNode, className: string) => ReactNode;
  /** Wrap the tab, e.g. in a ContextMenu. */
  wrap?: (tab: ReactNode) => ReactNode;
  /** Trailing control on the active tab, shown on hover/focus (e.g. a ⋯ menu). */
  menu?: ReactNode;
  keyshortcuts?: string;
};

/**
 * Detail-page sub-tabs (PR Conversation / Commits / Checks, project views).
 * Ghost buttons; the active tab is `bg-muted` with foreground text. The row
 * scrolls horizontally and keeps the active tab in view.
 */
export function SubTabs({
  label,
  tabs,
  trailing,
  end,
  className,
  iconClassName = "@max-xl/pane:hidden",
}: {
  label: string;
  tabs: SubTab[];
  /** Right after the last tab (e.g. a + button). */
  trailing?: ReactNode;
  /** Pushed to the far end of the row. */
  end?: ReactNode;
  className?: string;
  /** Where tab icons drop out as the pane narrows. */
  iconClassName?: string;
}) {
  const row = useRef<HTMLDivElement>(null);
  const activeKey = tabs.find((t) => t.active)?.key;
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll when the active tab changes.
  useEffect(() => {
    row.current
      ?.querySelector<HTMLElement>("[aria-current='page']")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeKey]);
  return (
    <nav aria-label={label} className={cn("flex min-w-0 items-center gap-2 py-3", className)}>
      <div
        ref={row}
        // The padding leaves room for focus rings, which the scroll box would cut off.
        className="-m-0.5 flex min-w-0 items-center gap-1 overflow-x-auto p-0.5 [scrollbar-width:none]"
      >
        {tabs.map((t) => {
          const Icon = t.icon;
          // Only the active tab carries its menu, so inactive tabs reserve no space for it.
          const menu = t.active ? t.menu : undefined;
          const tab = (
            <span key={t.key} className="group/subtab relative flex shrink-0 items-center">
              <Button variant="ghost" asChild>
                {t.link(
                  <>
                    {Icon && <Icon data-icon="inline-start" className={iconClassName} />}
                    <span className="max-w-48 truncate">{t.label}</span>
                    {typeof t.count === "number" && (
                      <span className="tabular-nums text-muted-foreground">{t.count}</span>
                    )}
                    {t.dot && (
                      <span className="flex items-center">
                        <span
                          aria-hidden
                          className="size-1.5 shrink-0 rounded-full bg-(--color-warning)"
                        />
                        <span className="sr-only">Unsaved changes</span>
                      </span>
                    )}
                  </>,
                  cn(t.active && "bg-muted !text-foreground font-medium", menu && "pr-7"),
                )}
              </Button>
              {menu && <span className="absolute right-1 flex">{menu}</span>}
            </span>
          );
          return t.wrap ? <span key={t.key}>{t.wrap(tab)}</span> : tab;
        })}
        {trailing}
      </div>
      {end && <div className="ml-auto flex shrink-0 items-center gap-2">{end}</div>}
    </nav>
  );
}
