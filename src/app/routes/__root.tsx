import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, Outlet } from "@tanstack/react-router";
import { RouteError } from "@/app/components/shell/PageError";

// Each tab renders its own copy of this tree (see TabHost). App-wide overlays
// — palette, help, scroll controls — live once in TabHost, bound to the focused tab.
export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: Outlet,
  // Every route below without its own error page ends up here, inside its tab.
  errorComponent: RouteError,
});
