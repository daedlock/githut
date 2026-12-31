import { ChevronDown, CircleAlert } from "lucide-react";
import { Button } from "@/app/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/app/components/ui/collapsible";
import { track } from "@/app/lib/analytics";

function GitHubMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className={className}>
      <path
        fillRule="evenodd"
        d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"
      />
    </svg>
  );
}

/** Each OAuth scope the worker asks for (OAUTH_SCOPES), and what needs it. */
const PERMISSIONS = [
  {
    scope: "repo",
    why: "Read and change code, issues and pull requests, in private repositories too. GitHub has no narrower permission that covers them.",
  },
  { scope: "project", why: "Read and change your GitHub Projects." },
  { scope: "read:org", why: "Read which organizations and teams you belong to." },
  { scope: "read:user", why: "Read your profile, to know who is signed in." },
] as const;

export type LoginCardProps = {
  errorMessage?: string;
  /** The shared link that led here, opened after signing in. */
  returnTo?: string;
  onLogin: () => void;
};

export function LoginCard({ errorMessage, returnTo, onLogin }: LoginCardProps) {
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-title font-semibold tracking-tight text-foreground">Sign in</h1>
        <p className="mt-1 text-body text-muted-foreground">
          {returnTo ? (
            <>
              Sign in to open <span className="font-medium text-foreground">{returnTo}</span>.
            </>
          ) : (
            "A fast workspace for your GitHub repositories, reviews and issues."
          )}
        </p>
      </div>

      {errorMessage ? (
        <div
          role="alert"
          className="flex gap-2 rounded-md bg-destructive/10 px-3 py-2 text-ui text-foreground"
        >
          <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
          {errorMessage}
        </div>
      ) : null}

      <Button
        size="lg"
        className="w-full bg-black text-white hover:bg-black/90 dark:bg-white dark:text-black dark:hover:bg-white/90"
        onClick={() => {
          track("login_clicked");
          onLogin();
        }}
      >
        <GitHubMark className="size-[15px]" />
        Continue with GitHub
      </Button>

      <Collapsible className="flex flex-col gap-3">
        <p className="text-ui text-muted-foreground">
          Your access token stays in this browser. GitHut's server passes it to GitHub when needed
          and never stores it.
        </p>
        <CollapsibleTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            className="group -ml-2 self-start text-muted-foreground"
          >
            What GitHut asks for
            <ChevronDown
              data-icon="inline-end"
              className="transition-transform group-data-[state=open]:rotate-180"
            />
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <dl className="flex flex-col gap-2.5 text-ui">
            {PERMISSIONS.map((p) => (
              <div key={p.scope}>
                <dt className="font-mono text-code text-foreground">{p.scope}</dt>
                <dd className="text-muted-foreground">{p.why}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-ui text-muted-foreground">
            You can revoke access at any time in GitHub's settings under Applications.
          </p>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}
