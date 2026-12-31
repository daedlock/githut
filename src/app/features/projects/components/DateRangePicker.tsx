import { useState } from "react";
import { Button } from "@/app/components/ui/button";
import { Calendar } from "@/app/components/ui/calendar";
import { localDay } from "../model/filter";

/** A calendar day as a local date, so the picker highlights the same day in every timezone. */
const localDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y!, m! - 1, d!);
};

/** Two clicks: a start, then an end, in either order. Nothing is saved after the first one. */
export function DateRangePicker({
  start,
  end,
  onPick,
  onClear,
}: {
  start: string | null;
  end: string | null;
  onPick: (start: string, end: string) => void;
  onClear?: () => void;
}) {
  const [first, setFirst] = useState<Date | null>(null);
  const saved = start && end ? { from: localDate(start), to: localDate(end) } : undefined;
  return (
    <>
      <Calendar
        mode="range"
        autoFocus
        numberOfMonths={2}
        defaultMonth={saved?.from}
        selected={first ? { from: first, to: undefined } : saved}
        onSelect={(_, day) => {
          if (!first) return setFirst(day);
          const [a, b] = [localDay(first), localDay(day)].sort();
          onPick(a!, b!);
        }}
      />
      <div className="flex h-10 items-center justify-between gap-4 border-t border-border pr-2 pl-3">
        <span aria-live="polite" className="text-caption text-muted-foreground">
          {first ? "Now pick the last day" : "Pick the first day"}
        </span>
        {onClear && (
          <Button variant="ghost" size="xs" onClick={onClear}>
            Clear dates
          </Button>
        )}
      </div>
    </>
  );
}
