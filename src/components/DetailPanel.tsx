import { AlertCircle, ArrowRight, Check, FolderOpen, Loader2 } from "lucide-react";

import { formatBytes, hasQuality } from "@/lib/api";
import type { QueueItem } from "@/lib/queue";
import { hasMetaChange } from "@/lib/queue";
import { KindIcon } from "@/components/KindIcon";
import { WaveformPlayer } from "@/components/WaveformPlayer";
import { MetadataFields } from "@/components/MetadataFields";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

interface Props {
  item: QueueItem;
  outputDir: string | null;
  onPatch: (patch: Partial<QueueItem>) => void;
  onConvert: () => void;
  onReveal: (path: string) => void;
}

export function DetailPanel({ item, outputDir, onPatch, onConvert, onReveal }: Props) {
  const { info } = item;
  const unsupported = info.targets.length === 0;
  const converting = item.status === "converting";
  const metaTagCount = info.metadata.reduce((n, g) => n + g.tags.length, 0);

  return (
    <Card className="flex h-full flex-col overflow-hidden">
      <CardHeader className="gap-1">
        <div className="flex items-center gap-2">
          <KindIcon kind={info.kind} className="size-5 shrink-0 text-muted-foreground" />
          <span className="truncate font-medium" title={info.name}>
            {info.name}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Badge variant="secondary">{info.format || "?"}</Badge>
          <span>{formatBytes(info.size)}</span>
          {info.mime && <span className="truncate">{info.mime}</span>}
        </div>
      </CardHeader>

      <CardContent className="flex-1 space-y-5 overflow-y-auto">
        {/* preview */}
        {info.kind === "audio" ? (
          <WaveformPlayer path={info.path} />
        ) : (
          <div className="space-y-3">
            <div className="flex min-h-[8rem] items-center justify-center overflow-hidden rounded-lg border bg-muted/40">
              {typeof item.thumb === "string" ? (
                <img
                  src={item.thumb}
                  alt={info.name}
                  className="max-h-56 w-full object-contain"
                />
              ) : item.thumb === null ? (
                <KindIcon kind={info.kind} className="size-10 text-muted-foreground" />
              ) : (
                <Loader2 className="size-6 animate-spin text-muted-foreground" />
              )}
            </div>
            {/* video: poster frame above, audio waveform below */}
            {info.kind === "video" && <WaveformPlayer path={info.path} />}
          </div>
        )}

        {unsupported ? (
          <div className="flex items-center gap-2 rounded-md border border-dashed p-4 text-sm text-muted-foreground">
            <AlertCircle className="size-4" />
            This file type isn't supported for conversion.
          </div>
        ) : (
          <>
            {/* target format */}
            <div className="space-y-2">
              <Label>Convert to</Label>
              <div className="flex items-center gap-3">
                <Badge variant="outline" className="font-mono">
                  {info.format || info.kind}
                </Badge>
                <ArrowRight className="size-4 text-muted-foreground" />
                <Select value={item.target} onValueChange={(v) => onPatch({ target: v })}>
                  <SelectTrigger className="w-[140px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {info.targets.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t.toUpperCase()}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* quality */}
            {hasQuality(item.target) && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>Quality</Label>
                  <span className="text-sm tabular-nums text-muted-foreground">
                    {item.quality}
                  </span>
                </div>
                <Slider
                  min={1}
                  max={100}
                  step={1}
                  value={[item.quality]}
                  onValueChange={([v]) => onPatch({ quality: v })}
                />
              </div>
            )}

            {info.kind !== "other" && (
              <>
                <Separator />

                <Tabs defaultValue="edit">
                  <TabsList className="w-full">
                    <TabsTrigger value="edit" className="flex-1">
                      Metadata
                    </TabsTrigger>
                    <TabsTrigger value="view" className="flex-1">
                      View all ({metaTagCount})
                    </TabsTrigger>
                  </TabsList>

                  {/* --- edit --- */}
                  <TabsContent value="edit" className="pt-3">
                    <MetadataFields item={item} onPatch={onPatch} />
                  </TabsContent>

                  {/* --- view all --- */}
                  <TabsContent value="view" className="pt-2">
                    <ScrollArea className="h-[320px] rounded-md border">
                      <div className="space-y-4 p-3">
                        {info.metadata.length === 0 && (
                          <p className="text-sm text-muted-foreground">No metadata found.</p>
                        )}
                        {info.metadata.map((g) => (
                          <div key={g.group} className="space-y-1">
                            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                              {g.group}
                            </p>
                            <dl className="space-y-0.5">
                              {g.tags.map((t) => (
                                <div
                                  key={t.name}
                                  className="flex gap-3 text-xs leading-relaxed"
                                >
                                  <dt className="w-40 shrink-0 truncate text-muted-foreground">
                                    {t.name}
                                  </dt>
                                  <dd className="min-w-0 flex-1 break-words font-mono">
                                    {t.value}
                                  </dd>
                                </div>
                              ))}
                            </dl>
                          </div>
                        ))}
                      </div>
                    </ScrollArea>
                  </TabsContent>
                </Tabs>
              </>
            )}
          </>
        )}
      </CardContent>

      <CardFooter className="flex-col items-stretch gap-3 border-t">
        <div className="min-h-5 text-xs">
          {item.status === "done" && item.outputPath ? (
            <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
              <Check className="size-4 shrink-0" />
              <span className="truncate">Saved: {item.outputPath.split("/").pop()}</span>
              <Button
                variant="link"
                size="sm"
                className="h-auto p-0 text-xs"
                onClick={() => onReveal(item.outputPath!)}
              >
                <FolderOpen className="size-3" /> Reveal
              </Button>
            </div>
          ) : item.status === "error" ? (
            <div className="flex items-start gap-2 text-destructive">
              <AlertCircle className="size-4 shrink-0" />
              <span className="break-words">{item.message}</span>
            </div>
          ) : (
            <span className="text-muted-foreground">
              {outputDir ? `Saves to ${outputDir}` : "Saves next to the original file"}
            </span>
          )}
        </div>

        <Button
          className="w-full"
          disabled={unsupported || converting || !item.target}
          onClick={onConvert}
        >
          {converting ? (
            <>
              <Loader2 className="size-4 animate-spin" /> Converting…
            </>
          ) : (
            <>
              Convert to {item.target.toUpperCase()}
              {hasMetaChange(item) && (
                <span className="opacity-70">· metadata edited</span>
              )}
            </>
          )}
        </Button>
      </CardFooter>
    </Card>
  );
}
