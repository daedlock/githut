import { z } from "zod";
import { useDiffPrefs } from "@/app/components/code/diffPrefs";
import { CONTAINER_WIDTH_OPTIONS } from "@/app/lib/containerWidth";
import { THEME_OPTIONS } from "@/app/lib/themeCatalog";
import { CODE_FONT_IDS, CODE_FONT_SIZE_IDS, UI_FONT_IDS } from "@/app/lib/typography";
import { useAuthStore } from "@/app/stores/auth";
import { useFavoritesStore } from "@/app/stores/favorites";
import { useSettingsStore } from "@/app/stores/settings";
import { useSidebarStore } from "@/app/stores/sidebar";
import { type Palette, useThemeStore } from "@/app/stores/theme";

const PALETTES = new Set<string>(THEME_OPTIONS.map((option) => option.palette));
const WIDTHS = CONTAINER_WIDTH_OPTIONS.map((option) => option.id);

// Anything a newer or older GitHut doesn't know is left out, not refused.
const known = <T extends z.ZodType>(schema: T) => schema.optional().catch(undefined);

const PreferencesSchema = z.object({
  app: z.literal("githut"),
  version: z.literal(1),
  theme: known(
    z.object({
      palette: z.custom<Palette>((value) => typeof value === "string" && PALETTES.has(value)),
      preference: z.enum(["light", "dark", "system"]),
    }),
  ),
  settings: known(
    z.object({
      containerWidth: known(z.enum(WIDTHS)),
      repoColor: known(z.boolean()),
      repoFavicons: known(z.boolean()),
      analyticsEnabled: known(z.boolean()),
      diffMode: known(z.enum(["split", "unified"])),
      uiFont: known(z.enum(UI_FONT_IDS)),
      codeFont: known(z.enum(CODE_FONT_IDS)),
      codeFontSize: known(z.enum(CODE_FONT_SIZE_IDS)),
      codeLigatures: known(z.boolean()),
    }),
  ),
  diff: known(z.object({ wrap: z.boolean(), hideWhitespace: z.boolean() })),
  sidebar: known(z.object({ width: z.number(), collapsed: z.boolean() })),
  favorites: known(
    z.array(
      z.object({
        kind: z.enum(["repo", "view"]),
        href: z.string().regex(/^\/(?!\/)/),
      }),
    ),
  ),
});
export type Preferences = z.infer<typeof PreferencesSchema>;

/** What a preferences file holds. Never the session, drafts or anything from GitHub. */
export function currentPreferences(): Preferences {
  const { palette, preference } = useThemeStore.getState();
  const s = useSettingsStore.getState();
  const { wrap, hideWhitespace } = useDiffPrefs.getState();
  const { width, collapsed } = useSidebarStore.getState();
  return {
    app: "githut",
    version: 1,
    theme: { palette, preference },
    settings: {
      containerWidth: s.containerWidth,
      repoColor: s.repoColor,
      repoFavicons: s.repoFavicons,
      analyticsEnabled: s.analyticsEnabled,
      diffMode: s.diffMode,
      uiFont: s.uiFont,
      codeFont: s.codeFont,
      codeFontSize: s.codeFontSize,
      codeLigatures: s.codeLigatures,
    },
    diff: { wrap, hideWhitespace },
    sidebar: { width, collapsed },
    favorites: useFavoritesStore
      .getState()
      .forAccount(useAuthStore.getState().accountId)
      .map(({ kind, href }) => ({ kind, href })),
  };
}

/** Throws with a sentence for the reader when the file isn't ours. */
export function parsePreferences(text: string): Preferences {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error("This file isn't a GitHut preferences file.");
  }
  const parsed = PreferencesSchema.safeParse(json);
  if (parsed.success) return parsed.data;
  const version = (json as { app?: unknown; version?: unknown } | null) ?? {};
  if (version.app === "githut" && typeof version.version === "number")
    throw new Error("This file was saved by a different version of GitHut.");
  throw new Error("This file isn't a GitHut preferences file.");
}

/** Favorites are added to the ones already here; everything else is replaced. */
export function applyPreferences(preferences: Preferences) {
  const { theme, settings, diff, sidebar, favorites } = preferences;
  if (settings) {
    const s = useSettingsStore.getState();
    if (settings.containerWidth !== undefined) s.setContainerWidth(settings.containerWidth);
    if (settings.repoColor !== undefined) s.setRepoColor(settings.repoColor);
    if (settings.repoFavicons !== undefined) s.setRepoFavicons(settings.repoFavicons);
    if (settings.analyticsEnabled !== undefined) s.setAnalyticsEnabled(settings.analyticsEnabled);
    if (settings.diffMode !== undefined) s.setDiffMode(settings.diffMode);
    if (settings.uiFont !== undefined) s.setUiFont(settings.uiFont);
    if (settings.codeFont !== undefined) s.setCodeFont(settings.codeFont);
    if (settings.codeFontSize !== undefined) s.setCodeFontSize(settings.codeFontSize);
    if (settings.codeLigatures !== undefined) s.setCodeLigatures(settings.codeLigatures);
  }
  if (diff) {
    useDiffPrefs.getState().setWrap(diff.wrap);
    useDiffPrefs.getState().setHideWhitespace(diff.hideWhitespace);
  }
  if (sidebar) {
    useSidebarStore.getState().resize(Math.max(200, sidebar.width));
    if (sidebar.collapsed) useSidebarStore.setState({ collapsed: true });
  }
  const { accountId } = useAuthStore.getState();
  for (const item of favorites ?? []) useFavoritesStore.getState().add(accountId, item);
  if (theme) useThemeStore.getState().setTheme(theme.palette, theme.preference);
}

export function downloadPreferences() {
  const blob = new Blob([`${JSON.stringify(currentPreferences(), null, 2)}\n`], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "githut-preferences.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
