import { useBlocker } from "@tanstack/react-router";
import { type ReactNode, useRef } from "react";
import { ConfirmDialog } from "@/app/components/ui/confirm-dialog";

/** Asks before a page with unsaved work is left. Call `allow` once it is saved. */
export function useLeaveGuard(
  dirty: boolean,
  copy: { title: string; description: ReactNode },
): { dialog: ReactNode; allow: () => void } {
  const allowed = useRef(false);
  const blocker = useBlocker({
    shouldBlockFn: () => dirty && !allowed.current,
    enableBeforeUnload: () => dirty && !allowed.current,
    withResolver: true,
  });
  return {
    allow: () => {
      allowed.current = true;
    },
    dialog: (
      <ConfirmDialog
        open={blocker.status === "blocked"}
        onOpenChange={(open) => !open && blocker.reset?.()}
        title={copy.title}
        description={copy.description}
        confirmLabel="Leave"
        cancelLabel="Stay"
        onConfirm={() => blocker.proceed?.()}
      />
    ),
  };
}
