import type { FileInfo, KeyVal } from "./api";

export type ItemStatus = "ready" | "converting" | "done" | "error";

export interface QueueItem {
  id: string;
  info: FileInfo;
  target: string;
  quality: number;
  stripAll: boolean;
  /** current value of each text edit field, keyed by field.key */
  fields: Record<string, string>;
  removeGps: boolean;
  status: ItemStatus;
  message?: string;
  outputPath?: string;
  /** base64 JPEG data URL preview; undefined until loaded, null if unavailable */
  thumb?: string | null;
}

let counter = 0;

export function makeItem(info: FileInfo): QueueItem {
  const fields: Record<string, string> = {};
  for (const f of info.editable) {
    if (f.input === "text") fields[f.key] = f.value;
  }
  return {
    id: `${Date.now()}-${counter++}`,
    info,
    target: info.targets[0] ?? "",
    quality: info.kind === "image" ? 90 : 75,
    stripAll: false,
    fields,
    removeGps: false,
    status: "ready",
  };
}

/** Only the fields the user actually changed (or a GPS wipe) get sent. */
export function buildEdits(item: QueueItem): KeyVal[] {
  if (item.stripAll) return [];
  const edits: KeyVal[] = [];
  for (const f of item.info.editable) {
    if (f.input !== "text") continue;
    const cur = item.fields[f.key] ?? "";
    if (cur !== f.value) edits.push({ key: f.key, value: cur });
  }
  if (item.removeGps) edits.push({ key: "gps", value: "" });
  return edits;
}

/** Whether this item has any pending metadata change. */
export function hasMetaChange(item: QueueItem): boolean {
  return item.stripAll || item.removeGps || buildEdits(item).length > 0;
}
