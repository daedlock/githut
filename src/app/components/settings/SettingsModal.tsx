import { Keyboard } from "lucide-react";
import { AccountSettings } from "@/app/components/settings/AccountSettings";
import { AlertsSetting } from "@/app/components/settings/AlertsSetting";
import { CodeFontPicker } from "@/app/components/settings/CodeFontPicker";
import { ContainerWidthPicker } from "@/app/components/settings/ContainerWidthPicker";
import { MovePreferences } from "@/app/components/settings/MovePreferences";
import { SettingsSwitch } from "@/app/components/settings/SettingsSwitch";
import { ThemePicker } from "@/app/components/settings/ThemePicker";
import { Button } from "@/app/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/app/components/ui/dialog";
import { FieldGroup, FieldLegend, FieldSet } from "@/app/components/ui/field";
import { Kbd } from "@/app/components/ui/kbd";
import { useKeyboardHelpStore } from "@/app/stores/keyboardHelp";
import { useSettingsStore } from "@/app/stores/settings";
import { closeSettings, useSettingsModal } from "@/app/stores/settingsModal";

export function SettingsModal() {
  const open = useSettingsModal((s) => s.open);
  const repoColor = useSettingsStore((s) => s.repoColor);
  const setRepoColor = useSettingsStore((s) => s.setRepoColor);
  const repoFavicons = useSettingsStore((s) => s.repoFavicons);
  const setRepoFavicons = useSettingsStore((s) => s.setRepoFavicons);
  const analyticsEnabled = useSettingsStore((s) => s.analyticsEnabled);
  const setAnalyticsEnabled = useSettingsStore((s) => s.setAnalyticsEnabled);

  return (
    <Dialog open={open} onOpenChange={(next) => !next && closeSettings()}>
      <DialogContent
        className="flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] flex-col overflow-hidden sm:max-w-[48rem]"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          (
            document.querySelector<HTMLButtonElement>('[aria-label="Open user menu"]') ??
            document.querySelector<HTMLButtonElement>("[data-sidebar-toggle]")
          )?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>Preferences stay in this browser.</DialogDescription>
        </DialogHeader>
        <FieldGroup className="min-h-0 min-w-0 overflow-y-auto pr-1">
          <FieldSet className="min-w-0">
            <FieldLegend>Appearance</FieldLegend>
            <ThemePicker />
            <CodeFontPicker />
          </FieldSet>
          <FieldSet className="min-w-0">
            <FieldLegend>Workspace</FieldLegend>
            <ContainerWidthPicker />
            <SettingsSwitch
              title="Repository colours"
              description="Use colour to help distinguish repository marks."
              checked={repoColor}
              onCheckedChange={setRepoColor}
            />
            <SettingsSwitch
              title="Repository favicons"
              description="Show a repository's own favicon in place of its mark when it has one."
              checked={repoFavicons}
              onCheckedChange={setRepoFavicons}
            />
          </FieldSet>
          <FieldSet className="min-w-0">
            <FieldLegend>Notifications</FieldLegend>
            <AlertsSetting />
          </FieldSet>
          <FieldSet className="min-w-0">
            <FieldLegend>Privacy</FieldLegend>
            <SettingsSwitch
              title="Product analytics"
              description="Help improve GitHut with privacy-friendly usage analytics."
              checked={analyticsEnabled}
              onCheckedChange={setAnalyticsEnabled}
            />
          </FieldSet>
          <FieldSet className="min-w-0">
            <FieldLegend>Keyboard</FieldLegend>
            <Button
              variant="outline"
              size="sm"
              className="w-fit"
              onClick={() => {
                closeSettings();
                useKeyboardHelpStore.getState().openHelp();
              }}
            >
              <Keyboard data-icon="inline-start" />
              Show keyboard shortcuts
              <Kbd>?</Kbd>
            </Button>
          </FieldSet>
          <FieldSet className="min-w-0">
            <FieldLegend>Move to another browser</FieldLegend>
            <MovePreferences />
          </FieldSet>
          <FieldSet className="min-w-0">
            <FieldLegend>Account</FieldLegend>
            <AccountSettings />
          </FieldSet>
        </FieldGroup>
      </DialogContent>
    </Dialog>
  );
}
