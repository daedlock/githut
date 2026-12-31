export type ShortcutMap = Record<string, () => void>;

/** Whether the primary modifier (`⌘` in chords) is Command rather than Ctrl. */
export const IS_MAC =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/i.test(navigator.platform);
/** The primary modifier's label for shortcut hints: ⌘ on Apple platforms, Ctrl elsewhere. */
export const MOD_KEY = IS_MAC ? "⌘" : "Ctrl";
