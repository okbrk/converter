import { File as FileIcon, Film, Image as ImageIcon, Music } from "lucide-react";
import type { MediaKind } from "@/lib/api";

export function KindIcon({ kind, className }: { kind: MediaKind; className?: string }) {
  const Comp =
    kind === "image"
      ? ImageIcon
      : kind === "audio"
        ? Music
        : kind === "video"
          ? Film
          : FileIcon;
  return <Comp className={className} />;
}
