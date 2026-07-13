import { useEffect, useState } from "react";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { Download, Loader2, X } from "lucide-react";

import { Button } from "@/components/ui/button";

type Phase = "available" | "downloading" | "error";

/** Checks for an update on mount; shows a banner when one is available. Silent
 *  when up to date, offline, or running in dev (updater not configured). */
export function UpdateBanner() {
  const [update, setUpdate] = useState<Update | null>(null);
  const [phase, setPhase] = useState<Phase>("available");
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    check()
      .then((u) => {
        if (!cancelled && u?.available) setUpdate(u);
      })
      .catch(() => {
        /* offline / no release / dev build — stay silent */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!update || dismissed) return null;

  const install = async () => {
    setPhase("downloading");
    try {
      await update.downloadAndInstall();
      await relaunch();
    } catch {
      setPhase("error");
    }
  };

  return (
    <div className="flex items-center gap-2 border-b bg-primary/10 px-4 py-2 text-sm">
      <Download className="size-4 shrink-0 text-primary" />
      <span className="min-w-0 flex-1 truncate">
        {phase === "error"
          ? "Update failed — try again later."
          : `Update available — v${update.version}`}
      </span>
      {phase === "downloading" ? (
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" /> Downloading…
        </span>
      ) : (
        <Button size="sm" className="h-7" onClick={install}>
          {phase === "error" ? "Retry" : "Update & Restart"}
        </Button>
      )}
      <button
        onClick={() => setDismissed(true)}
        className="shrink-0 text-muted-foreground hover:text-foreground"
        title="Dismiss"
      >
        <X className="size-4" />
      </button>
    </div>
  );
}
