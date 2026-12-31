import { Download, ExternalLink, FileWarning, Maximize2, ZoomIn, ZoomOut } from "lucide-react";
import { useState } from "react";
import { EmptyState, ErrorState } from "@/app/components/PageState";
import { downloadFile } from "@/app/components/repo/downloads";
import { Button } from "@/app/components/ui/button";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import { useObjectUrl } from "@/app/hooks/useObjectUrl";
import { type RepoFile, useRepoBlob } from "@/app/hooks/useRepoFile";
import { cn } from "@/app/lib/cn";
import { formatBytes, MAX_BLOB_BYTES } from "@/app/lib/github/fileBytes";
import { extensionOf, mediaKindForPath } from "@/app/lib/github/media";

export type PreviewKind = "image" | "video" | "audio" | "pdf";

/** How the browser itself can show this file, if it can. */
export function previewKind(path: string): PreviewKind | null {
  if (extensionOf(path) === "pdf") return "pdf";
  return mediaKindForPath(path);
}

/** A picture, player or PDF for a file that isn't text, or a plain way to save it. */
export function BlobMedia({ file, owner, repo }: { file: RepoFile; owner: string; repo: string }) {
  const kind = previewKind(file.path);
  const tooBig = file.size > MAX_BLOB_BYTES;
  const showable = !!kind && !tooBig;
  const blob = useRepoBlob(owner, repo, file, { enabled: showable });
  const url = useObjectUrl(blob.data);
  // Formats like some .mov files pass the extension check but not the decoder.
  const [failed, setFailed] = useState(false);

  if (blob.isError)
    return (
      <ErrorState
        title="Couldn't load this file"
        error={blob.error}
        onRetry={() => void blob.refetch()}
        className="py-12"
      />
    );
  if (!showable || failed || (kind === "pdf" && !navigator.pdfViewerEnabled))
    return (
      <EmptyState
        icon={FileWarning}
        title={kind ? "Can't preview this file" : "Binary file"}
        description={
          tooBig
            ? `${formatBytes(file.size)} is over the 100 MB that GitHub's API serves. Clone the repository to get it.`
            : `${formatBytes(file.size)}. ${kind ? "Your browser can't show it" : "There's no text to show"}, but you can download it.`
        }
        action={
          !tooBig && (
            <Button size="sm" variant="secondary" onClick={() => downloadFile(owner, repo, file)}>
              <Download data-icon="inline-start" />
              Download
            </Button>
          )
        }
        className="py-12"
      />
    );
  if (!url)
    return (
      <SkeletonGroup label="Loading preview" className="p-6">
        <Skeleton className="h-64 w-full" />
      </SkeletonGroup>
    );

  if (kind === "image")
    return <ImagePreview src={url} name={file.name} onError={() => setFailed(true)} />;
  if (kind === "video")
    return (
      <div className="flex justify-center bg-muted p-4">
        {/* biome-ignore lint/a11y/useMediaCaption: repository videos come without captions. */}
        <video
          src={url}
          controls
          className="max-h-[75vh] max-w-full"
          onError={() => setFailed(true)}
        />
      </div>
    );
  if (kind === "audio")
    return (
      <div className="p-6">
        {/* biome-ignore lint/a11y/useMediaCaption: repository audio comes without captions. */}
        <audio src={url} controls className="w-full" onError={() => setFailed(true)} />
      </div>
    );
  return (
    <div className="flex flex-col">
      <iframe src={url} title={file.name} className="h-[75vh] w-full bg-muted" />
      <div className="flex items-center gap-2 border-t border-border px-3 py-2">
        <Button asChild size="sm" variant="ghost">
          <a href={url} target="_blank" rel="noreferrer">
            <ExternalLink data-icon="inline-start" />
            Open the PDF in a browser tab
          </a>
        </Button>
      </div>
    </div>
  );
}

const ZOOM_STEPS = [0.1, 0.25, 0.5, 1, 2, 4, 8];

function ImagePreview({ src, name, onError }: { src: string; name: string; onError: () => void }) {
  // null fits the image to the pane.
  const [zoom, setZoom] = useState<number | null>(null);
  const [natural, setNatural] = useState<{ width: number; height: number }>();
  const smaller = ZOOM_STEPS.findLast((step) => step < (zoom ?? 1));
  const larger = ZOOM_STEPS.find((step) => step > (zoom ?? 1));

  return (
    <div className="flex flex-col">
      <div className="flex h-10 items-center gap-1 border-b border-border px-3">
        <span className="min-w-0 flex-1 truncate font-mono text-caption tabular-nums text-muted-foreground">
          {natural && natural.width > 0 && `${natural.width} × ${natural.height}`}
          {zoom !== null && ` · ${Math.round(zoom * 100)}%`}
        </span>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label="Zoom out"
          title="Zoom out"
          disabled={smaller === undefined}
          onClick={() => setZoom(smaller ?? null)}
        >
          <ZoomOut />
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label="Zoom in"
          title="Zoom in"
          disabled={larger === undefined}
          onClick={() => setZoom(larger ?? null)}
        >
          <ZoomIn />
        </Button>
        <Button size="xs" variant="ghost" aria-pressed={zoom === 1} onClick={() => setZoom(1)}>
          Actual size
        </Button>
        <Button
          size="xs"
          variant="ghost"
          aria-pressed={zoom === null}
          onClick={() => setZoom(null)}
        >
          <Maximize2 data-icon="inline-start" />
          Fit
        </Button>
      </div>
      <div
        className={cn(
          "max-h-[75vh] overflow-auto p-4",
          // Transparent pictures need something to stand out against.
          "bg-[repeating-conic-gradient(var(--color-muted)_0%_25%,var(--color-background)_0%_50%)] bg-size-[16px_16px]",
        )}
      >
        <img
          src={src}
          alt={name}
          onError={onError}
          onLoad={(e) =>
            setNatural({
              width: e.currentTarget.naturalWidth,
              height: e.currentTarget.naturalHeight,
            })
          }
          className={cn("mx-auto", zoom === null && "max-h-[calc(75vh-2rem)] max-w-full")}
          style={
            zoom !== null && natural
              ? { width: natural.width * zoom, maxWidth: "none", height: "auto" }
              : undefined
          }
        />
      </div>
    </div>
  );
}
