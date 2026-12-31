import type { ReactNode } from "react";
import { Button } from "@/app/components/ui/button";
import { cn } from "@/app/lib/cn";
import { describeError } from "@/app/lib/github/errors";

const TONES = { danger: "--color-danger", warning: "--color-warning" } as const;

/** A tinted panel for something about the run that needs reading. */
export function Panel({
  tone,
  className,
  children,
  label,
}: {
  tone?: keyof typeof TONES;
  className?: string;
  children: ReactNode;
  label: string;
}) {
  return (
    <section
      aria-label={label}
      className={cn("rounded-lg border border-border p-4", className)}
      style={
        tone && {
          borderColor: `color-mix(in oklab, var(${TONES[tone]}) 40%, var(--color-border))`,
          backgroundColor: `color-mix(in oklab, var(${TONES[tone]}) 6%, var(--color-bg))`,
        }
      }
    >
      {children}
    </section>
  );
}

/** Part of a page that couldn't load, while the rest of it still works. */
export function QueryError({
  title,
  error,
  onRetry,
}: {
  title: string;
  error?: unknown;
  onRetry?: () => void;
}) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg bg-muted p-3 text-ui">
      <p className="min-w-0 flex-1 basis-64">
        {title}{" "}
        {error ? <span className="text-muted-foreground">{describeError(error)}</span> : null}
      </p>
      {onRetry ? (
        <Button size="sm" variant="secondary" onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </div>
  );
}
