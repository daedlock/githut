import { useState } from "react";
import {
  type AlertsSupport,
  alertsPermission,
  enableAlerts,
  useAlertsStore,
} from "@/app/features/notifications/alerts";
import { SettingsSwitch } from "./SettingsSwitch";

const DESCRIPTIONS: Record<AlertsSupport, string> = {
  granted:
    "Show a system notification when something new needs you and GitHut isn't in front. GitHut has to be open in a tab.",
  default:
    "Show a system notification when something new needs you and GitHut isn't in front. Your browser will ask first.",
  denied:
    "Your browser is blocking notifications from GitHut. Allow them in the site settings, next to the address bar, then turn this on.",
  unsupported: "This browser can't show notifications from a web page.",
};

export function AlertsSetting() {
  const enabled = useAlertsStore((state) => state.enabled);
  const [permission, setPermission] = useState(alertsPermission);
  return (
    <SettingsSwitch
      title="Browser alerts"
      description={DESCRIPTIONS[permission]}
      checked={enabled && permission === "granted"}
      disabled={permission === "unsupported"}
      onCheckedChange={(next) => {
        if (next) void enableAlerts().then(setPermission);
        else useAlertsStore.setState({ enabled: false });
      }}
    />
  );
}
