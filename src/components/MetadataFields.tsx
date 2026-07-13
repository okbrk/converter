import { MapPin } from "lucide-react";

import type { QueueItem } from "@/lib/queue";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

/** Metadata editing controls (strip-all, remove-GPS, editable fields). Shared
 *  by the full window's detail panel and the menu-bar popover. */
export function MetadataFields({
  item,
  onPatch,
}: {
  item: QueueItem;
  onPatch: (patch: Partial<QueueItem>) => void;
}) {
  const textFields = item.info.editable.filter((f) => f.input === "text");
  const gps = item.info.editable.find((f) => f.input === "gps");

  return (
    <div className="space-y-3">
      <label className="flex cursor-pointer items-start gap-3 rounded-lg border p-3">
        <Switch
          checked={item.stripAll}
          onCheckedChange={(v) => onPatch({ stripAll: v })}
        />
        <div className="space-y-0.5">
          <p className="text-sm font-medium leading-none">Remove all metadata</p>
          <p className="text-xs text-muted-foreground">Strip every tag from the output.</p>
        </div>
      </label>

      <div className={item.stripAll ? "pointer-events-none space-y-3 opacity-40" : "space-y-3"}>
        {gps && (
          <div className="flex items-center justify-between gap-2 rounded-lg border p-2.5">
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <MapPin className="size-4 shrink-0 text-muted-foreground" />
              <span className="font-medium">Location</span>
              <span className="truncate text-muted-foreground">{gps.value || "none"}</span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className="text-xs text-muted-foreground">Remove</span>
              <Switch
                disabled={!gps.value}
                checked={item.removeGps}
                onCheckedChange={(v) => onPatch({ removeGps: v })}
              />
            </div>
          </div>
        )}

        {textFields.map((f) => (
          <div key={f.key} className="space-y-1.5">
            <Label htmlFor={`${item.id}-${f.key}`} className="text-xs text-muted-foreground">
              {f.label}
            </Label>
            <Input
              id={`${item.id}-${f.key}`}
              value={item.fields[f.key] ?? ""}
              placeholder="—"
              onChange={(e) =>
                onPatch({ fields: { ...item.fields, [f.key]: e.target.value } })
              }
            />
          </div>
        ))}
      </div>
    </div>
  );
}
