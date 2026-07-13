import { FolderOpen, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface Props {
  dragging: boolean;
  compact?: boolean;
  onBrowse: () => void;
}

export function DropZone({ dragging, compact, onBrowse }: Props) {
  if (compact) {
    return (
      <Button variant="outline" className="w-full" onClick={onBrowse}>
        <Plus className="size-4" />
        Add files
      </Button>
    );
  }

  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-4 rounded-xl border-2 border-dashed p-12 text-center transition-colors",
        dragging
          ? "border-primary bg-primary/5"
          : "border-border bg-muted/30",
      )}
    >
      <div className="flex size-14 items-center justify-center rounded-full bg-muted">
        <FolderOpen className="size-7 text-muted-foreground" />
      </div>
      <div className="space-y-1">
        <p className="text-base font-medium">Drop images or media here</p>
        <p className="text-sm text-muted-foreground">
          HEIC, JPG, PNG, MPEG, MP4, MOV and more
        </p>
      </div>
      <Button onClick={onBrowse}>
        <Plus className="size-4" />
        Browse files
      </Button>
    </div>
  );
}
