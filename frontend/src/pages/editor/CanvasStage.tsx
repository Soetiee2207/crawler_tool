import type { RefObject } from "react";
import { Eye, Loader2, Pause, Play, Zap } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { fmtTime } from "@/lib/utils";

interface CanvasStageProps {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  stageMode: "live" | "mp4";
  onStageModeChange: (mode: "live" | "mp4") => void;
  previewUrl: string | null;
  previewDirty: boolean;
  buildingPreview: boolean;
  onBuildPreview: () => void;
  playing: boolean;
  onTogglePlay: () => void;
  t: number;
  total: number;
  onSeek: (nextT: number) => void;
}

export function CanvasStage({
  canvasRef,
  stageMode,
  onStageModeChange,
  previewUrl,
  previewDirty,
  buildingPreview,
  onBuildPreview,
  playing,
  onTogglePlay,
  t,
  total,
  onSeek,
}: CanvasStageProps) {
  return (
    <Card className="lg:col-span-5">
      <CardContent className="p-4 flex flex-col items-center gap-3">
        <div className="flex w-full items-center justify-between gap-2">
          <div className="inline-flex rounded-lg bg-muted p-0.5 text-xs">
            <button
              type="button"
              onClick={() => onStageModeChange("live")}
              className={`px-2.5 py-1 rounded-md cursor-pointer font-medium ${
                stageMode === "live" ? "bg-card text-foreground shadow-2xs" : "text-muted-foreground"
              }`}
            >
              <Eye className="inline h-3.5 w-3.5 mr-1" />
              Xem trực tiếp
            </button>
            <button
              type="button"
              onClick={() => onStageModeChange("mp4")}
              className={`px-2.5 py-1 rounded-md cursor-pointer font-medium ${
                stageMode === "mp4" ? "bg-card text-foreground shadow-2xs" : "text-muted-foreground"
              }`}
            >
              <Zap className="inline h-3.5 w-3.5 mr-1" />
              Pre-Export MP4
            </button>
          </div>
          {stageMode === "mp4" && previewDirty && previewUrl && (
            <Badge variant="warning">Cần dựng lại</Badge>
          )}
        </div>

        {stageMode === "live" ? (
          <>
            <canvas
              ref={canvasRef}
              width={270}
              height={480}
              className="rounded-xl border shadow-sm bg-zinc-900"
            />
            <div className="w-full flex items-center gap-2">
              <Button size="icon" variant="outline" className="h-8 w-8" onClick={onTogglePlay}>
                {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              </Button>
              <input
                type="range"
                min={0}
                max={total}
                step={0.05}
                value={t}
                onChange={(e) => onSeek(Number(e.target.value))}
                className="flex-1 accent-rose-600"
              />
              <span className="text-xs font-mono text-muted-foreground w-24 text-right">
                {fmtTime(t)} / {fmtTime(total)}
              </span>
            </div>
          </>
        ) : previewUrl ? (
          <video
            key={previewUrl}
            src={previewUrl}
            controls
            autoPlay
            className="w-[270px] h-[480px] rounded-xl border bg-black object-contain"
          />
        ) : (
          <div className="w-[270px] h-[480px] rounded-xl border bg-muted/40 flex flex-col items-center justify-center gap-3 p-4 text-center">
            <div className="text-xs text-muted-foreground">Chưa dựng bản Pre-Export MP4</div>
            <Button size="sm" onClick={onBuildPreview} disabled={buildingPreview}>
              {buildingPreview ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
              Dựng xem trước ngay
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
