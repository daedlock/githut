import { AlertCircle, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/app/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/app/components/ui/empty";
import { describeError } from "@/app/lib/github/errors";

/** A page, list or panel that has nothing to show. */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <Empty className={className}>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Icon />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        {description && <EmptyDescription>{description}</EmptyDescription>}
      </EmptyHeader>
      {action && <EmptyContent>{action}</EmptyContent>}
    </Empty>
  );
}

/** A read that failed: what failed, why, and a way to try again. */
export function ErrorState({
  title,
  error,
  onRetry,
  action,
  className,
}: {
  title: string;
  error?: unknown;
  onRetry?: () => void;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div role="alert" className="contents">
      <EmptyState
        icon={AlertCircle}
        title={title}
        description={error ? describeError(error) : undefined}
        action={
          (onRetry || action) && (
            <div className="flex items-center gap-2">
              {onRetry && (
                <Button size="sm" variant="secondary" onClick={onRetry}>
                  Try again
                </Button>
              )}
              {action}
            </div>
          )
        }
        className={className}
      />
    </div>
  );
}
