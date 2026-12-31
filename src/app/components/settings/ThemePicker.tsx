import { Check } from "lucide-react";
import { useState } from "react";
import { Input } from "@/app/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/app/components/ui/toggle-group";
import { track } from "@/app/lib/analytics";
import { cn } from "@/app/lib/cn";
import { THEME_OPTIONS, type ThemeOption } from "@/app/lib/themeCatalog";
import { type ThemePreference, useResolvedTheme, useThemeStore } from "@/app/stores/theme";

const PREFERENCES: { value: ThemePreference; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
];

function matches(option: ThemeOption, query: string) {
  const text = [option.name, ...option.keywords].join(" ").toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

export function ThemePicker() {
  const palette = useThemeStore((s) => s.palette);
  const preference = useThemeStore((s) => s.preference);
  const setTheme = useThemeStore((s) => s.setTheme);
  const setPreference = useThemeStore((s) => s.setPreference);
  const resolvedTheme = useResolvedTheme();
  const [query, setQuery] = useState("");

  const effectivePreference = preference === "system" ? resolvedTheme : preference;
  const activeId = THEME_OPTIONS.find(
    (option) => option.palette === palette && option.preference === effectivePreference,
  )?.id;
  const groups = (["light", "dark"] as const)
    .map((mode) => ({
      mode,
      options: THEME_OPTIONS.filter((option) => option.mode === mode && matches(option, query)),
    }))
    .filter((group) => group.options.length > 0);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-ui font-medium text-foreground">Mode</span>
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          aria-label="Light or dark mode"
          value={preference}
          onValueChange={(value) => {
            if (!value) return;
            track("theme_preference_changed", { preference: value as ThemePreference });
            setPreference(value as ThemePreference);
          }}
        >
          {PREFERENCES.map((option) => (
            <ToggleGroupItem key={option.value} value={option.value}>
              {option.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <Input
          type="search"
          aria-label="Find a theme"
          placeholder="Find a theme"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="h-7 w-full text-ui sm:ml-auto sm:w-48"
        />
      </div>

      {groups.length === 0 && (
        <p className="text-ui text-muted-foreground">No theme matches “{query.trim()}”.</p>
      )}
      {groups.map(({ mode, options }) => (
        <fieldset key={mode} className="min-w-0">
          <legend className="pb-2 text-caption text-muted-foreground">
            {mode === "light" ? "Light" : "Dark"}
          </legend>
          <div className="grid grid-cols-2 gap-1 sm:grid-cols-3">
            {options.map((option) => {
              const active = activeId === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={active}
                  aria-label={`${option.name} theme`}
                  onClick={() => {
                    track("theme_changed", {
                      palette: option.palette,
                      preference: option.preference,
                    });
                    setTheme(option.palette, option.preference);
                  }}
                  className={cn(
                    "flex min-w-0 items-center gap-2.5 rounded-md px-2.5 py-2 text-left outline-none transition-colors",
                    "focus-visible:ring-1 focus-visible:ring-ring",
                    active
                      ? "bg-accent text-foreground"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  <span className="inline-flex shrink-0 items-center gap-1" aria-hidden>
                    {option.swatches.map((color) => (
                      <span
                        key={color}
                        className="size-2 rounded-full ring-1 ring-foreground/10"
                        style={{ backgroundColor: color }}
                      />
                    ))}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-ui">{option.label}</span>
                  {active && <Check className="size-3.5 shrink-0" aria-hidden />}
                </button>
              );
            })}
          </div>
        </fieldset>
      ))}
    </div>
  );
}
