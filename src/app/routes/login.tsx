import { createFileRoute, redirect, useSearch } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { LoginCard } from "@/app/components/LoginCard";
import { ThemeToggle } from "@/app/components/ThemeToggle";
import { DotPattern } from "@/app/components/ui/dot-pattern";
import { startLogin } from "@/app/lib/auth";
import { peekReturnPath } from "@/app/lib/returnPath";
import { getTabMeta } from "@/app/lib/tabMeta";
import { useAuthStore } from "@/app/stores/auth";

const LoginSearch = z.object({
  error: z.string().optional(),
});

const ERROR_COPY: Record<string, string> = {
  access_denied:
    "You didn't approve GitHut on GitHub, so nothing was shared. Try again when ready.",
  bad_state: "This sign-in took too long or started in another window. Try again.",
  missing_params: "GitHub didn't finish the sign-in. Try again.",
  token_exchange_failed: "GitHub didn't accept the sign-in. Try again.",
  bad_verification_code: "This sign-in link was already used or has expired. Try again.",
  no_token: "GitHub didn't return an access token. Try again.",
  expired: "Your GitHub sign-in expired or was revoked. Sign in again to continue.",
};

export const Route = createFileRoute("/login")({
  validateSearch: LoginSearch,
  beforeLoad: () => {
    if (useAuthStore.getState().token) throw redirect({ to: "/" });
  },
  component: LoginPage,
});

function LoginPage() {
  const { error } = useSearch({ from: "/login" });
  // The code comes from the URL, so anything unknown gets a plain message
  // instead of being shown.
  const errorMessage = error
    ? (ERROR_COPY[error] ?? "Signing in didn't work. Try again.")
    : undefined;
  const [returnTo] = useState(peekReturnPath);

  return (
    <div className="relative flex min-h-full flex-col items-center justify-center overflow-hidden bg-background px-4 py-12">
      <DotPattern
        width={20}
        height={20}
        cr={1}
        className="z-0 text-foreground/30 [mask-image:radial-gradient(ellipse_at_center,white,transparent_70%)]"
      />

      <div className="absolute top-0 right-0 z-10 flex h-9 items-center px-3">
        <ThemeToggle />
      </div>

      <div className="relative z-10 mb-6 flex flex-col items-center gap-3">
        <svg
          width={60}
          height={60}
          viewBox="0 0 100 100"
          aria-label="GitHut"
          className="text-foreground"
        >
          <path
            fillRule="evenodd"
            fill="currentColor"
            d="M50 4 A46 46 0 1 1 50 96 A46 46 0 1 1 50 4 Z M54 32 L67 43 Q71 47 71 52 L71 62 Q71 68 65 68 L35 68 Q29 68 29 62 L29 52 Q29 47 33 43 L46 32 Q50 28 54 32 Z"
          />
        </svg>
        <span
          className="text-foreground"
          style={{
            fontFamily: '"Inter Variable", Inter, ui-sans-serif, system-ui, sans-serif',
            fontSize: 20,
            fontWeight: 800,
            letterSpacing: "-0.04em",
            lineHeight: 1,
          }}
        >
          githut
        </span>
      </div>

      <div className="relative z-10 w-full max-w-[360px] rounded-xl bg-muted p-6">
        <LoginCard
          onLogin={startLogin}
          errorMessage={errorMessage}
          returnTo={returnTo ? pageName(returnTo) : undefined}
        />
      </div>
    </div>
  );
}

/** "PR #7 in octo/app" for the link waiting behind the login page. */
function pageName(href: string): string {
  const { label, sublabel } = getTabMeta(href.split(/[?#]/)[0]!);
  return sublabel && sublabel.split("/")[1] !== label
    ? `${label} in ${sublabel}`
    : (sublabel ?? label);
}
