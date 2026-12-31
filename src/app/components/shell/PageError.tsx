import { type ErrorComponentProps, useRouter } from "@tanstack/react-router";
import { RefreshCw, TriangleAlert } from "lucide-react";
import { Component, type ErrorInfo, type ReactNode } from "react";
import { EmptyState } from "@/app/components/PageState";
import { Button } from "@/app/components/ui/button";
import { describeError } from "@/app/lib/github/errors";
import { isStaleBuildError } from "@/app/lib/staleBuild";

/** What a crashed page shows in its place. The rest of the workspace keeps running. */
export function PageError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const stale = isStaleBuildError(error);
  const reload = () => window.location.reload();
  return (
    <div role="alert" className="flex min-h-(--pane-height,100dvh) flex-col justify-center">
      <EmptyState
        icon={stale ? RefreshCw : TriangleAlert}
        title={stale ? "GitHut was updated" : "This page stopped working"}
        description={
          stale
            ? "Reload to get the new version. Your tabs and drafts are kept."
            : `Your other tabs and drafts are fine. ${describeError(error)}`
        }
        action={
          stale ? (
            <Button size="sm" onClick={reload}>
              Reload
            </Button>
          ) : (
            <div className="flex items-center gap-2">
              <Button size="sm" onClick={onRetry}>
                Try again
              </Button>
              <Button size="sm" variant="secondary" onClick={reload}>
                Reload GitHut
              </Button>
            </div>
          )
        }
      />
    </div>
  );
}

/** The router's error page: trying again also re-runs the route's loader. */
export function RouteError({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <PageError
      error={error}
      onRetry={() => {
        reset();
        void router.invalidate();
      }}
    />
  );
}

/** Keeps a crash inside `children`. Without a `fallback` they disappear until the next reload. */
export class ErrorBoundary extends Component<
  { children: ReactNode; fallback?: (error: unknown, reset: () => void) => ReactNode },
  { failure: { error: unknown } | null }
> {
  override state: { failure: { error: unknown } | null } = { failure: null };

  static getDerivedStateFromError(error: unknown) {
    return { failure: { error } };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error(error, info.componentStack);
  }

  reset = () => this.setState({ failure: null });

  override render() {
    const { failure } = this.state;
    if (!failure) return this.props.children;
    return this.props.fallback?.(failure.error, this.reset) ?? null;
  }
}
