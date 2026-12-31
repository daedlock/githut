import type { LucideIcon } from "lucide-react";
import type { ComponentProps } from "react";
import { Button } from "@/app/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/app/components/ui/tooltip";

/** An icon-only button that says what it does on hover, on focus and to a screen reader. */
export function TipButton({
  icon: Icon,
  label,
  iconClassName,
  ...props
}: { icon: LucideIcon; label: string; iconClassName?: string } & Omit<
  ComponentProps<typeof Button>,
  "children" | "aria-label"
>) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon-xs" aria-label={label} {...props}>
          <Icon className={iconClassName} />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
