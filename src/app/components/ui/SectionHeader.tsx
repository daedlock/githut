import type { ReactNode } from "react";

/**
 * A sidebar card's heading: icon, sentence-case title, optional picker.
 * Shared by the issue, PR and project item sidebars.
 */
export function SectionHeader({
  icon,
  title,
  picker,
}: {
  icon: ReactNode;
  title: string;
  picker?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-muted-foreground">{icon}</span>
      <span className="flex-1 text-caption font-medium text-muted-foreground">{title}</span>
      {picker}
    </div>
  );
}

/** The quiet line a sidebar section shows when it has nothing. */
export function SectionEmpty({ children }: { children: ReactNode }) {
  return <span className="text-ui text-muted-foreground">{children}</span>;
}
