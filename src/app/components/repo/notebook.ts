import { z } from "zod";

// Multi-line strings are stored as a string or as a list of lines.
const Text = z
  .union([z.string(), z.array(z.string())])
  .transform((v) => (Array.isArray(v) ? v.join("") : v));

const Output = z.looseObject({
  output_type: z.string(),
  text: Text.optional(),
  data: z.record(z.string(), z.unknown()).optional(),
  ename: z.string().optional(),
  evalue: z.string().optional(),
  traceback: z.array(z.string()).optional(),
});

const Notebook = z.looseObject({
  cells: z.array(
    z.looseObject({
      cell_type: z.string(),
      source: Text,
      execution_count: z.number().nullish(),
      outputs: z.array(Output).optional(),
    }),
  ),
  metadata: z
    .looseObject({
      language_info: z.looseObject({ name: z.string() }).optional(),
      kernelspec: z.looseObject({ language: z.string().optional() }).optional(),
    })
    .optional(),
});

export type NotebookOutput =
  | { kind: "text"; text: string }
  | { kind: "error"; text: string }
  | { kind: "image"; src: string };

export type NotebookCell = {
  kind: "markdown" | "code" | "raw";
  source: string;
  count?: number;
  outputs: NotebookOutput[];
};

// biome-ignore lint/suspicious/noControlCharactersInRegex: tracebacks carry terminal colour codes.
const ANSI = /\u001b\[[0-9;]*m/g;

function readOutput(output: z.infer<typeof Output>): NotebookOutput | null {
  if (output.output_type === "error")
    return {
      kind: "error",
      text: (output.traceback?.join("\n") || `${output.ename}: ${output.evalue}`).replace(ANSI, ""),
    };
  if (output.text !== undefined) return { kind: "text", text: output.text.replace(ANSI, "") };
  for (const type of ["image/png", "image/jpeg"]) {
    const image = Text.safeParse(output.data?.[type]);
    if (image.success)
      return { kind: "image", src: `data:${type};base64,${image.data.replace(/\s/g, "")}` };
  }
  // HTML output is left out on purpose: it is the author's own markup and scripts.
  const text = Text.safeParse(output.data?.["text/plain"]);
  return text.success ? { kind: "text", text: text.data } : null;
}

/** A Jupyter notebook as readable cells; null when the file isn't one (or is the old v3 format). */
export function parseNotebook(content: string): { language: string; cells: NotebookCell[] } | null {
  let json: unknown;
  try {
    json = JSON.parse(content);
  } catch {
    return null;
  }
  const parsed = Notebook.safeParse(json);
  if (!parsed.success) return null;
  const { cells, metadata } = parsed.data;
  return {
    language: metadata?.language_info?.name ?? metadata?.kernelspec?.language ?? "python",
    cells: cells.map((cell) => ({
      kind: cell.cell_type === "markdown" ? "markdown" : cell.cell_type === "code" ? "code" : "raw",
      source: cell.source,
      count: cell.execution_count ?? undefined,
      outputs: (cell.outputs ?? []).map(readOutput).filter((o) => o !== null),
    })),
  };
}
