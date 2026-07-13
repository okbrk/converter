import { AlertCircle, Check, Loader2, X } from "lucide-react";
import type { QueueItem } from "@/lib/queue";
import { KindIcon } from "@/components/KindIcon";
import { cn } from "@/lib/utils";

function StatusDot({ item }: { item: QueueItem }) {
  if (item.status === "converting")
    return <Loader2 className="size-4 shrink-0 animate-spin text-amber-500" />;
  if (item.status === "done")
    return <Check className="size-4 shrink-0 text-emerald-500" />;
  if (item.status === "error")
    return <AlertCircle className="size-4 shrink-0 text-destructive" />;
  return null;
}

export function QueueRow({
  item,
  active,
  onSelect,
  onRemove,
}: {
  item: QueueItem;
  active: boolean;
  onSelect: () => void;
  onRemove: () => void;
}) {
  return (
    <div
      onClick={onSelect}
      className={cn(
        "group flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-left",
        active ? "bg-muted" : "hover:bg-muted/60",
      )}
    >
      <div className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded bg-muted">
        {item.thumb ? (
          <img src={item.thumb} alt="" className="size-full object-cover" />
        ) : (
          <KindIcon kind={item.info.kind} className="size-4 text-muted-foreground" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm">{item.info.name}</p>
        <p className="text-xs text-muted-foreground">
          {item.info.format || item.info.kind}
          {item.target && ` → ${item.target.toUpperCase()}`}
        </p>
      </div>
      <StatusDot item={item} />
      <button
        onClick={(e) => {
          e.stopPropagation();
          onRemove();
        }}
        className="shrink-0 text-muted-foreground opacity-0 transition-opacity hover:text-foreground group-hover:opacity-100"
      >
        <X className="size-4" />
      </button>
    </div>
  );
}
