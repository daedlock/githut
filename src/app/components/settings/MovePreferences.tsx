import { Download, Upload } from "lucide-react";
import { useRef } from "react";
import { toast } from "sonner";
import { Button } from "@/app/components/ui/button";
import { applyPreferences, downloadPreferences, parsePreferences } from "./preferencesFile";

export function MovePreferences() {
  const input = useRef<HTMLInputElement>(null);
  const load = async (file: File) => {
    try {
      applyPreferences(parsePreferences(await file.text()));
      toast.success("Preferences loaded");
    } catch (error) {
      toast.error("Couldn't load preferences", {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };
  return (
    <div className="flex flex-col gap-3">
      <p className="text-ui text-muted-foreground">
        Preferences are stored in this browser and don't sync. To use them somewhere else, save them
        to a file and load it there. The file holds your theme, fonts, layout and favorites, and
        never your GitHub session.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={downloadPreferences}>
          <Download data-icon="inline-start" />
          Save to file
        </Button>
        <Button variant="outline" size="sm" onClick={() => input.current?.click()}>
          <Upload data-icon="inline-start" />
          Load from file
        </Button>
        <input
          ref={input}
          type="file"
          accept="application/json,.json"
          aria-label="Preferences file"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            // Cleared so the same file can be picked again.
            event.target.value = "";
            if (file) void load(file);
          }}
        />
      </div>
    </div>
  );
}
