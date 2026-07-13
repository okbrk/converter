import { useEffect, useRef, useState } from "react";
import WaveSurfer from "wavesurfer.js";
import { Loader2, Music, Pause, Play } from "lucide-react";

import { audioPreview, formatTime, type AudioPreview } from "@/lib/api";
import { Button } from "@/components/ui/button";

/** SoundCloud-style waveform player for an audio (or video's audio) file. */
export function WaveformPlayer({ path }: { path: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WaveSurfer | null>(null);
  const [data, setData] = useState<AudioPreview | null>(null);
  const [error, setError] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);

  // Fetch peaks + playable source for this file.
  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(false);
    setPlaying(false);
    setCurrent(0);
    audioPreview(path)
      .then((d) => !cancelled && setData(d))
      .catch(() => !cancelled && setError(true));
    return () => {
      cancelled = true;
    };
  }, [path]);

  // Build the waveform once data + container are ready.
  useEffect(() => {
    if (!containerRef.current || !data) return;
    const ws = WaveSurfer.create({
      container: containerRef.current,
      height: 72,
      waveColor: "#9ca3af",
      progressColor: "#f97316",
      cursorColor: "#f97316",
      cursorWidth: 1,
      barWidth: 2,
      barGap: 1,
      barRadius: 2,
      normalize: true,
      url: data.src,
      peaks: [data.peaks],
      duration: data.duration,
    });
    ws.on("play", () => setPlaying(true));
    ws.on("pause", () => setPlaying(false));
    ws.on("finish", () => setPlaying(false));
    ws.on("timeupdate", (t: number) => setCurrent(t));
    wsRef.current = ws;
    return () => {
      ws.destroy();
      wsRef.current = null;
    };
  }, [data]);

  if (error) {
    return (
      <div className="flex h-32 flex-col items-center justify-center gap-2 rounded-lg border bg-muted/40 text-sm text-muted-foreground">
        <Music className="size-8" />
        No audio preview available
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex h-32 items-center justify-center rounded-lg border bg-muted/40">
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="flex items-center gap-3 rounded-lg border bg-muted/40 p-3">
      <Button
        size="icon"
        variant="secondary"
        className="size-10 shrink-0 rounded-full"
        aria-label={playing ? "Pause" : "Play"}
        onClick={() => wsRef.current?.playPause()}
      >
        {playing ? <Pause className="size-5" /> : <Play className="size-5 translate-x-px" />}
      </Button>
      <div className="min-w-0 flex-1">
        <div ref={containerRef} className="w-full" />
        <div className="mt-1 flex justify-between text-xs tabular-nums text-muted-foreground">
          <span>{formatTime(current)}</span>
          <span>{formatTime(data.duration)}</span>
        </div>
      </div>
    </div>
  );
}
