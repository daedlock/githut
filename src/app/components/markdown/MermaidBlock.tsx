import { type ReactNode, useEffect, useId, useState } from "react";
import { usePalette, useResolvedTheme } from "@/app/stores/theme";

/** A ```mermaid block as a diagram; its source when it doesn't parse. */
export function MermaidBlock({ code, fallback }: { code: string; fallback: ReactNode }) {
  const id = `mermaid-${useId().replace(/[^\w-]/g, "")}`;
  const palette = usePalette();
  const theme = useResolvedTheme();
  const [svg, setSvg] = useState<string | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a theme change redraws with its colours
  useEffect(() => {
    let current = true;
    void (async () => {
      try {
        const { default: mermaid } = await import("mermaid");
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          suppressErrorRendering: true,
          theme: theme === "dark" ? "dark" : "neutral",
          fontFamily: "inherit",
        });
        const drawn = await mermaid.render(id, code);
        if (current) setSvg(drawn.svg);
      } catch {
        if (current) setSvg(null);
      }
    })();
    return () => {
      current = false;
    };
  }, [code, id, theme, palette]);

  if (!svg) return fallback;
  return (
    <div
      role="img"
      aria-label="Diagram"
      className="my-4 flex justify-center overflow-x-auto rounded-md border border-border p-4 [&_svg]:h-auto [&_svg]:max-w-full"
      // Mermaid's strict mode sanitizes the labels it draws.
      // biome-ignore lint/security/noDangerouslySetInnerHtml: SVG rendered locally by mermaid
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
