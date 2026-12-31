import { Button } from "@/app/components/ui/button";
import { describeError } from "@/app/lib/github/errors";

/** One part of the page that didn't load, while the rest did. */
export function SectionError({
  what,
  error,
  onRetry,
}: {
  what: string;
  error: unknown;
  onRetry: () => void;
}) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-ui">
      <span className="min-w-0 text-muted-foreground">
        Couldn't load {what}. {describeError(error)}
      </span>
      <Button size="xs" variant="outline" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}

/** What a section needs from its query, so a failure can't pass for "none". */
export type SectionQuery<T> = {
  data: T | undefined;
  error: unknown;
  isPending: boolean;
  refetch: () => unknown;
};
