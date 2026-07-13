import { useCallback, useEffect, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";
import { revealItemInDir } from "@tauri-apps/plugin-opener";

import { convert, hasQuality, probe, thumbnail } from "@/lib/api";
import { buildEdits, makeItem, type QueueItem } from "@/lib/queue";

const FILTERS = [
  {
    name: "Media",
    extensions: [
      // images
      "heic", "heif", "jpg", "jpeg", "png", "tiff", "tif", "webp", "bmp", "gif",
      // video
      "mpeg", "mpg", "mpe", "mp4", "m4v", "mov", "mkv", "avi", "webm", "wmv",
      "flv", "m2ts", "mts", "ts", "3gp", "3g2", "ogv", "vob",
      // audio
      "mp3", "wav", "m4a", "aac", "flac", "ogg", "oga", "opus", "aiff", "aif", "wma",
    ],
  },
];

function errText(e: unknown): string {
  if (typeof e === "string") return e;
  if (e && typeof e === "object" && "message" in e) return String((e as { message: unknown }).message);
  return String(e);
}

const baseName = (p: string) => p.split("/").pop() ?? p;

export function shortDir(dir: string): string {
  const parts = dir.split("/").filter(Boolean);
  return parts.length > 2 ? `…/${parts.slice(-2).join("/")}` : dir;
}

/** All converter state + behavior, shared by the full window and the menubar popover. */
export function useConverter() {
  const [items, setItems] = useState<QueueItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [outputDir, setOutputDir] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [convertingAll, setConvertingAll] = useState(false);

  const itemsRef = useRef<QueueItem[]>([]);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const outputRef = useRef<string | null>(null);
  useEffect(() => {
    outputRef.current = outputDir;
  }, [outputDir]);

  // Follow the system light/dark preference.
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => document.documentElement.classList.toggle("dark", mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  const loadThumb = useCallback((id: string, path: string) => {
    thumbnail(path)
      .then((data) =>
        setItems((prev) => prev.map((i) => (i.id === id ? { ...i, thumb: data } : i))),
      )
      .catch(() =>
        setItems((prev) => prev.map((i) => (i.id === id ? { ...i, thumb: null } : i))),
      );
  }, []);

  const addPaths = useCallback(
    async (paths: string[]) => {
      const probed: QueueItem[] = [];
      const fails: string[] = [];
      for (const path of paths) {
        try {
          probed.push(makeItem(await probe(path)));
        } catch (e) {
          fails.push(`${baseName(path)}: ${errText(e)}`);
        }
      }
      const seen = new Set(itemsRef.current.map((i) => i.info.path));
      const fresh = probed.filter((i) => !seen.has(i.info.path));
      setError(fails.length ? fails.join("\n") : null);
      if (!fresh.length) return;
      setItems((prev) => [...prev, ...fresh]);
      setSelectedId((cur) => cur ?? fresh[0].id);
      for (const it of fresh) loadThumb(it.id, it.info.path);
    },
    [loadThumb],
  );

  // Window-level drag & drop (native Tauri event, per-webview).
  useEffect(() => {
    const unlisten = getCurrentWebview().onDragDropEvent((event) => {
      const p = event.payload;
      if (p.type === "enter" || p.type === "over") setDragging(true);
      else if (p.type === "leave") setDragging(false);
      else if (p.type === "drop") {
        setDragging(false);
        void addPaths(p.paths);
      }
    });
    return () => {
      void unlisten.then((f) => f());
    };
  }, [addPaths]);

  const browse = useCallback(async () => {
    const sel = await open({ multiple: true, filters: FILTERS });
    if (!sel) return;
    await addPaths(Array.isArray(sel) ? sel : [sel]);
  }, [addPaths]);

  const chooseOutput = useCallback(async () => {
    const dir = await open({ directory: true, multiple: false });
    if (typeof dir === "string") setOutputDir(dir);
  }, []);

  const patchItem = useCallback((id: string, patch: Partial<QueueItem>) => {
    setItems((prev) =>
      prev.map((i) => {
        if (i.id !== id) return i;
        const next = { ...i, ...patch };
        if (!("status" in patch) && (i.status === "done" || i.status === "error")) {
          next.status = "ready";
          next.message = undefined;
        }
        return next;
      }),
    );
  }, []);

  const removeItem = useCallback((id: string) => {
    setSelectedId((cur) => {
      if (cur !== id) return cur;
      const rest = itemsRef.current.filter((i) => i.id !== id);
      return rest[0]?.id ?? null;
    });
    setItems((prev) => prev.filter((i) => i.id !== id));
  }, []);

  const clearAll = useCallback(() => {
    setItems([]);
    setSelectedId(null);
    setError(null);
  }, []);

  const runConvert = useCallback(
    async (id: string) => {
      const item = itemsRef.current.find((i) => i.id === id);
      if (!item || !item.target) return;
      patchItem(id, { status: "converting", message: undefined });
      try {
        const res = await convert({
          path: item.info.path,
          kind: item.info.kind,
          target: item.target,
          quality: hasQuality(item.target) ? item.quality : null,
          outputDir: outputRef.current,
          stripAll: item.stripAll,
          keepMetadata: !item.stripAll,
          edits: buildEdits(item),
          overwrite: false,
        });
        patchItem(id, { status: "done", outputPath: res.outputPath, message: undefined });
      } catch (e) {
        patchItem(id, { status: "error", message: errText(e) });
      }
    },
    [patchItem],
  );

  const convertAll = useCallback(async () => {
    setConvertingAll(true);
    for (const it of itemsRef.current) {
      if (it.info.targets.length === 0 || it.status === "done") continue;
      await runConvert(it.id);
    }
    setConvertingAll(false);
  }, [runConvert]);

  const reveal = useCallback((path: string) => {
    void revealItemInDir(path).catch(() => {});
  }, []);

  const selected = items.find((i) => i.id === selectedId) ?? null;
  const convertibleCount = items.filter((i) => i.info.targets.length > 0).length;

  return {
    items,
    selectedId,
    setSelectedId,
    selected,
    outputDir,
    setOutputDir,
    dragging,
    error,
    setError,
    convertingAll,
    convertibleCount,
    addPaths,
    browse,
    chooseOutput,
    patchItem,
    removeItem,
    clearAll,
    runConvert,
    convertAll,
    reveal,
  };
}
