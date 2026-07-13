import { useState } from "react";
import { getCurrentWindow, Window } from "@tauri-apps/api/window";
import {
  AlertCircle,
  ArrowRight,
  Check,
  ChevronDown,
  FolderOpen,
  Loader2,
  Maximize2,
  Plus,
  RotateCcw,
  Tags,
  X,
} from "lucide-react";

import { formatBytes, hasQuality } from "@/lib/api";
import { hasMetaChange, type QueueItem } from "@/lib/queue";
import { useConverter, shortDir } from "@/lib/useConverter";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { DropZone } from "@/components/DropZone";
import { KindIcon } from "@/components/KindIcon";
import { MetadataFields } from "@/components/MetadataFields";
import { UpdateBanner } from "@/components/UpdateBanner";
import { WaveformPlayer } from "@/components/WaveformPlayer";
import { cn } from "@/lib/utils";

async function openFullWindow() {
  try {
    const main = await Window.getByLabel("main");
    if (main) {
      await main.show();
      await main.unminimize();
      await main.setFocus();
    }
    await getCurrentWindow().hide();
  } catch {
    /* window API not permitted — ignore */
  }
}

const statusRing: Record<string, string> = {
  done: "bg-emerald-500",
  error: "bg-destructive",
  converting: "bg-amber-500",
};

export default function MenubarApp() {
  const c = useConverter();
  const [showMeta, setShowMeta] = useState(false);
  const sel = c.selected;

  return (
    <div className="flex h-screen flex-col bg-background text-foreground">
      <UpdateBanner />
      <header className="flex items-center justify-between gap-2 border-b px-3 py-2">
        <span className="flex items-center gap-2 text-sm font-semibold">
          <span className="size-2 rounded-full bg-primary" /> Converter
        </span>
        <div className="flex items-center gap-0.5">
          <Button
            variant="ghost"
            size="sm"
            className="h-7 gap-1.5 px-2 text-xs text-muted-foreground"
            onClick={c.chooseOutput}
          >
            <FolderOpen className="size-3.5" />
            {c.outputDir ? shortDir(c.outputDir) : "Source folder"}
          </Button>
          {c.outputDir && (
            <Button
              variant="ghost"
              size="icon"
              className="size-7"
              title="Reset to source folder"
              onClick={() => c.setOutputDir(null)}
            >
              <RotateCcw className="size-3.5" />
            </Button>
          )}
          <Button variant="ghost" size="icon" className="size-7" title="Open full window" onClick={openFullWindow}>
            <Maximize2 className="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            title="Close"
            onClick={() => getCurrentWindow().hide()}
          >
            <X className="size-3.5" />
          </Button>
        </div>
      </header>

      {c.error && (
        <div className="flex items-start gap-2 border-b bg-destructive/10 px-3 py-1.5 text-xs text-destructive">
          <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
          <pre className="min-w-0 flex-1 whitespace-pre-wrap font-sans">{c.error}</pre>
          <button onClick={() => c.setError(null)} className="shrink-0">
            <X className="size-3.5" />
          </button>
        </div>
      )}

      {c.items.length === 0 ? (
        <div className="grid flex-1 place-items-center p-4">
          <DropZone dragging={c.dragging} onBrowse={c.browse} />
        </div>
      ) : (
        <>
          {/* file strip */}
          <div
            className={cn(
              "flex items-center gap-1.5 overflow-x-auto border-b px-2 py-2 transition-colors",
              c.dragging && "bg-primary/5",
            )}
          >
            {c.items.map((item) => (
              <div
                key={item.id}
                role="button"
                onClick={() => c.setSelectedId(item.id)}
                title={item.info.name}
                className={cn(
                  "group relative size-11 shrink-0 cursor-pointer overflow-hidden rounded-lg border-2",
                  item.id === c.selectedId ? "border-primary" : "border-transparent hover:border-border",
                )}
              >
                <div className="flex size-full items-center justify-center bg-muted">
                  {item.thumb ? (
                    <img src={item.thumb} alt="" className="size-full object-cover" />
                  ) : (
                    <KindIcon kind={item.info.kind} className="size-4 text-muted-foreground" />
                  )}
                </div>
                {statusRing[item.status] && (
                  <span
                    className={cn(
                      "absolute bottom-0.5 left-0.5 size-2 rounded-full ring-2 ring-background",
                      statusRing[item.status],
                    )}
                  />
                )}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    c.removeItem(item.id);
                  }}
                  className="absolute right-0 top-0 hidden rounded-bl bg-background/90 p-0.5 text-muted-foreground hover:text-foreground group-hover:block"
                >
                  <X className="size-3" />
                </button>
              </div>
            ))}
            <Button
              variant="outline"
              size="icon"
              className="size-11 shrink-0 border-dashed"
              title="Add files"
              onClick={c.browse}
            >
              <Plus className="size-4" />
            </Button>
          </div>

          {/* selected file */}
          <div className="min-h-0 flex-1 overflow-y-auto">
            {sel && (
              <div className="space-y-4 p-3">
                <div>
                  <p className="truncate text-sm font-semibold" title={sel.info.name}>
                    {sel.info.name}
                  </p>
                  <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                    <Badge variant="secondary" className="rounded px-1.5 py-0 text-[10px]">
                      {sel.info.format || "?"}
                    </Badge>
                    <span>{formatBytes(sel.info.size)}</span>
                  </div>
                </div>

                {sel.info.targets.length === 0 ? (
                  <div className="flex items-center gap-2 rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
                    <AlertCircle className="size-4 shrink-0" /> This file type can't be converted.
                  </div>
                ) : (
                  <>
                    {/* preview */}
                    {sel.info.kind === "audio" || sel.info.kind === "video" ? (
                      <WaveformPlayer path={sel.info.path} />
                    ) : typeof sel.thumb === "string" ? (
                      <img
                        src={sel.thumb}
                        alt=""
                        className="max-h-40 w-full rounded-lg border bg-muted/40 object-contain"
                      />
                    ) : (
                      <div className="flex h-24 items-center justify-center rounded-lg border bg-muted/40">
                        {sel.thumb === null ? (
                          <KindIcon kind={sel.info.kind} className="size-8 text-muted-foreground" />
                        ) : (
                          <Loader2 className="size-5 animate-spin text-muted-foreground" />
                        )}
                      </div>
                    )}

                    {/* target format */}
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2">
                        <Badge variant="outline" className="font-mono text-[10px]">
                          {sel.info.format || sel.info.kind}
                        </Badge>
                        <ArrowRight className="size-3.5 text-muted-foreground" />
                      </span>
                      <Select value={sel.target} onValueChange={(v) => c.patchItem(sel.id, { target: v })}>
                        <SelectTrigger className="h-8 w-28">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {sel.info.targets.map((t) => (
                            <SelectItem key={t} value={t}>
                              {t.toUpperCase()}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    {/* quality */}
                    {hasQuality(sel.target) && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-muted-foreground">Quality</span>
                          <span className="tabular-nums text-muted-foreground">{sel.quality}</span>
                        </div>
                        <Slider
                          min={1}
                          max={100}
                          step={1}
                          value={[sel.quality]}
                          onValueChange={([v]) => c.patchItem(sel.id, { quality: v })}
                        />
                      </div>
                    )}

                    {/* metadata (collapsible) */}
                    {sel.info.kind !== "other" && (
                      <div className="rounded-lg border">
                        <button
                          onClick={() => setShowMeta((v) => !v)}
                          className="flex w-full items-center justify-between px-3 py-2 text-sm font-medium"
                        >
                          <span className="flex items-center gap-2">
                            <Tags className="size-4 text-muted-foreground" />
                            Metadata
                            {hasMetaChange(sel) && <span className="size-1.5 rounded-full bg-primary" />}
                          </span>
                          <ChevronDown
                            className={cn(
                              "size-4 text-muted-foreground transition-transform",
                              showMeta && "rotate-180",
                            )}
                          />
                        </button>
                        {showMeta && (
                          <div className="border-t p-3">
                            <MetadataFields item={sel} onPatch={(p) => c.patchItem(sel.id, p)} />
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {/* footer */}
          <div className="space-y-2 border-t p-2">
            {sel && <StatusLine item={sel} outputDir={c.outputDir} onReveal={c.reveal} />}
            <div className="flex gap-2">
              {c.items.length > 1 && (
                <Button
                  variant="outline"
                  size="sm"
                  className="shrink-0"
                  onClick={c.convertAll}
                  disabled={c.convertingAll || c.convertibleCount === 0}
                >
                  {c.convertingAll ? <Loader2 className="size-4 animate-spin" /> : `All (${c.convertibleCount})`}
                </Button>
              )}
              {sel && (
                <Button
                  className="flex-1"
                  size="sm"
                  disabled={!sel.target || sel.status === "converting" || sel.info.targets.length === 0}
                  onClick={() => c.runConvert(sel.id)}
                >
                  {sel.status === "converting" ? (
                    <>
                      <Loader2 className="size-4 animate-spin" /> Converting…
                    </>
                  ) : (
                    <>Convert{sel.target && ` to ${sel.target.toUpperCase()}`}</>
                  )}
                </Button>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function StatusLine({
  item,
  outputDir,
  onReveal,
}: {
  item: QueueItem;
  outputDir: string | null;
  onReveal: (path: string) => void;
}) {
  if (item.status === "done" && item.outputPath) {
    return (
      <div className="flex items-center gap-1.5 px-1 text-xs text-emerald-600 dark:text-emerald-400">
        <Check className="size-3.5 shrink-0" />
        <span className="truncate">Saved {item.outputPath.split("/").pop()}</span>
        <button className="shrink-0 underline underline-offset-2" onClick={() => onReveal(item.outputPath!)}>
          Reveal
        </button>
      </div>
    );
  }
  if (item.status === "error") {
    return (
      <div className="flex items-start gap-1.5 px-1 text-xs text-destructive">
        <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
        <span className="break-words">{item.message}</span>
      </div>
    );
  }
  return (
    <p className="px-1 text-xs text-muted-foreground">
      {outputDir ? `Saves to ${shortDir(outputDir)}` : "Saves next to the original"}
    </p>
  );
}
