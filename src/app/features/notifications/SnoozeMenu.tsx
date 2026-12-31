import { AlarmClock } from "lucide-react";
import type { ReactNode } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu";
import { formatSnoozeTime, snoozeOptions } from "./triage";

function SnoozeItems({ onSnooze }: { onSnooze: (until: number) => void }) {
  const now = new Date();
  return (
    <DropdownMenuGroup>
      {snoozeOptions(now).map((option) => (
        <DropdownMenuItem key={option.id} onSelect={() => onSnooze(option.until)}>
          <span className="flex-1">{option.label}</span>
          <span className="pl-6 text-caption tabular-nums text-muted-foreground">
            {formatSnoozeTime(option.until, now.getTime())}
          </span>
        </DropdownMenuItem>
      ))}
      <DropdownMenuLabel className="max-w-56 text-caption font-normal whitespace-normal text-muted-foreground">
        Returns sooner if something new happens. Snoozes stay in this browser.
      </DropdownMenuLabel>
    </DropdownMenuGroup>
  );
}

/** Snooze times on their own button. */
export function SnoozeMenu({
  children,
  onSnooze,
}: {
  children: ReactNode;
  onSnooze: (until: number) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <SnoozeItems onSnooze={onSnooze} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Snooze times inside a row's own menu. */
export function SnoozeSubmenu({ onSnooze }: { onSnooze: (until: number) => void }) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <AlarmClock />
        Snooze
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        <SnoozeItems onSnooze={onSnooze} />
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}
