import { AlertCircle, FolderOpen, Loader2, RotateCcw, Trash2, X } from "lucide-react";

import { useConverter, shortDir } from "@/lib/useConverter";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { DetailPanel } from "@/components/DetailPanel";
import { DropZone } from "@/components/DropZone";
import { QueueRow } from "@/components/QueueRow";
import { UpdateBanner } from "@/components/UpdateBanner";
import { cn } from "@/lib/utils";

export default function App() {
  const c = useConverter();

  return (
    <div className="flex h-screen flex-col">
      <UpdateBanner />
      <header className="flex items-center justify-between border-b px-5 py-3">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
            <span className="size-2.5 rounded-sm bg-primary" />
            Converter
          </h1>
          <p className="text-xs text-muted-foreground">
            Convert HEIC / MPEG &amp; more · view, edit or strip metadata
          </p>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="sm" onClick={c.chooseOutput}>
            <FolderOpen className="size-4" />
            {c.outputDir ? shortDir(c.outputDir) : "Output: source folder"}
          </Button>
          {c.outputDir && (
            <Button
              variant="ghost"
              size="icon"
              className="size-8"
              title="Reset to source folder"
              onClick={() => c.setOutputDir(null)}
            >
              <RotateCcw className="size-4" />
            </Button>
          )}
        </div>
      </header>

      {c.error && (
        <div className="flex items-start gap-2 border-b bg-destructive/10 px-5 py-2 text-sm text-destructive">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <pre className="flex-1 whitespace-pre-wrap font-sans">{c.error}</pre>
          <button onClick={() => c.setError(null)} className="shrink-0">
            <X className="size-4" />
          </button>
        </div>
      )}

      {c.items.length === 0 ? (
        <div className="grid flex-1 place-items-center p-8">
          <div className="w-full max-w-md">
            <DropZone dragging={c.dragging} onBrowse={c.browse} />
          </div>
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(280px,340px)_1fr]">
          {/* queue */}
          <div
            className={cn(
              "flex min-h-0 flex-col border-r transition-colors",
              c.dragging && "bg-primary/5",
            )}
          >
            <div className="flex items-center justify-between px-3 py-2">
              <span className="text-sm font-medium">
                {c.items.length} file{c.items.length === 1 ? "" : "s"}
              </span>
              <Button variant="ghost" size="sm" onClick={c.clearAll}>
                <Trash2 className="size-4" /> Clear
              </Button>
            </div>
            <ScrollArea className="min-h-0 flex-1 border-y">
              <div className="p-1">
                {c.items.map((item) => (
                  <QueueRow
                    key={item.id}
                    item={item}
                    active={item.id === c.selectedId}
                    onSelect={() => c.setSelectedId(item.id)}
                    onRemove={() => c.removeItem(item.id)}
                  />
                ))}
              </div>
            </ScrollArea>
            <div className="space-y-2 p-3">
              <DropZone dragging={c.dragging} compact onBrowse={c.browse} />
              <Button
                className="w-full"
                onClick={c.convertAll}
                disabled={c.convertingAll || c.convertibleCount === 0}
              >
                {c.convertingAll ? (
                  <>
                    <Loader2 className="size-4 animate-spin" /> Converting…
                  </>
                ) : (
                  <>Convert all ({c.convertibleCount})</>
                )}
              </Button>
            </div>
          </div>

          {/* detail */}
          <div className="min-h-0 overflow-hidden p-4">
            {c.selected ? (
              <DetailPanel
                key={c.selected.id}
                item={c.selected}
                outputDir={c.outputDir}
                onPatch={(patch) => c.patchItem(c.selected!.id, patch)}
                onConvert={() => c.runConvert(c.selected!.id)}
                onReveal={c.reveal}
              />
            ) : (
              <div className="grid h-full place-items-center text-sm text-muted-foreground">
                Select a file to convert
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
