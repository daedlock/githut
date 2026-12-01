import { Flag, FolderGit2, Repeat2, UserRound } from "lucide-react";
import { Avatar } from "@/app/components/ui/avatar";
import type { ItemGroup } from "../model/grouping";
import { OptionDot, PriorityIcon, ProjectStatusIcon } from "./glyphs";

/** The leading glyph of a group header or board lane. */
export function GroupLead({ group }: { group: ItemGroup }) {
  const lead = group.lead;
  switch (lead.kind) {
    case "status":
      return <ProjectStatusIcon field={lead.field} optionId={lead.optionId} />;
    case "priority":
      return <PriorityIcon field={lead.field} optionId={lead.optionId} />;
    case "option":
      return (
        <span className="inline-flex size-4 items-center justify-center">
          <OptionDot color={group.key === "__none" ? null : lead.color} className="size-2" />
        </span>
      );
    case "iteration":
      return <Repeat2 className="size-3.5 text-(--color-fg-faint)" aria-hidden />;
    case "person":
      return lead.avatarUrl ? (
        <Avatar login={group.label} avatarUrl={lead.avatarUrl} size="xs" />
      ) : (
        <UserRound className="size-3.5 text-(--color-fg-faint)" aria-hidden />
      );
    case "repo":
      return <FolderGit2 className="size-3.5 text-(--color-fg-faint)" aria-hidden />;
    case "milestone":
      return <Flag className="size-3.5 text-(--color-fg-faint)" aria-hidden />;
    default:
      return null;
  }
}
