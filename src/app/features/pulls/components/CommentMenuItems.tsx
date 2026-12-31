import { Eye, EyeOff } from "lucide-react";
import {
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@/app/components/ui/dropdown-menu";
import { HIDE_REASONS, useHideComment } from "@/app/features/pulls/actions";

/** Hides a comment for everyone with one of GitHub's reasons, or shows it again. */
export function HideMenuItem({
  owner,
  repo,
  number,
  nodeId,
  hidden,
}: {
  owner: string;
  repo: string;
  number: number;
  nodeId: string;
  hidden: boolean;
}) {
  const hide = useHideComment(owner, repo, number);
  if (hidden)
    return (
      <DropdownMenuItem onSelect={() => hide.mutate({ nodeId, reason: null })}>
        <Eye />
        Unhide
      </DropdownMenuItem>
    );
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <EyeOff />
        Hide as
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        {HIDE_REASONS.map((reason) => (
          <DropdownMenuItem
            key={reason.id}
            onSelect={() => hide.mutate({ nodeId, reason: reason.id })}
          >
            {reason.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}
