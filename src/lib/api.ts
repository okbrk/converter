import { invoke } from "@tauri-apps/api/core";

export type MediaKind = "image" | "audio" | "video" | "other";

export interface MetaTag {
  name: string;
  value: string;
}

export interface MetaGroup {
  group: string;
  tags: MetaTag[];
}

export interface EditField {
  key: string;
  label: string;
  value: string;
  input: "text" | "gps";
}

export interface FileInfo {
  path: string;
  name: string;
  size: number;
  kind: MediaKind;
  format: string;
  mime: string;
  targets: string[];
  metadata: MetaGroup[];
  editable: EditField[];
}

export interface KeyVal {
  key: string;
  value: string;
}

export interface ConvertJob {
  path: string;
  kind: MediaKind;
  target: string;
  quality?: number | null;
  outputDir?: string | null;
  stripAll: boolean;
  keepMetadata: boolean;
  edits: KeyVal[];
  overwrite: boolean;
}

export interface ConvertResult {
  outputPath: string;
}

export interface AudioPreview {
  /** data: URL of a compact mp3 for playback */
  src: string;
  /** normalized 0..1 waveform peaks */
  peaks: number[];
  duration: number;
}

export function probe(path: string): Promise<FileInfo> {
  return invoke<FileInfo>("probe", { path });
}

export function convert(job: ConvertJob): Promise<ConvertResult> {
  return invoke<ConvertResult>("convert", { job });
}

/** Returns a base64 JPEG data URL preview, or rejects if none can be made. */
export function thumbnail(path: string): Promise<string> {
  return invoke<string>("thumbnail", { path });
}

/** Waveform peaks + a playable source for an audio/video file. */
export function audioPreview(path: string): Promise<AudioPreview> {
  return invoke<AudioPreview>("audio_preview", { path });
}

/** mm:ss from seconds. */
export function formatTime(seconds: number): string {
  if (!isFinite(seconds) || seconds < 0) seconds = 0;
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function formatBytes(bytes: number): string {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, i);
  return `${val.toFixed(val >= 10 || i === 0 ? 0 : 1)} ${units[i]}`;
}

/** Does this target support a quality slider? */
export function hasQuality(target: string): boolean {
  return target === "jpg" || target === "jpeg" || target === "mp3";
}
