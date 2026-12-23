import { useState, type RefObject } from "react";
import { Eye, Grid3x3, Loader2, Pause, Play, ShieldCheck, Zap } from "lucide-react";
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
  const [showSafeZone, setShowSafeZone] = useState(true);
  const [showGrid, setShowGrid] = useState(false);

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
          <div className="flex items-center gap-1">
            {stageMode === "live" && (
              <>
                <Button
                  type="button"
                  size="icon"
                  variant={showSafeZone ? "secondary" : "ghost"}
                  className="h-7 w-7"
                  onClick={() => setShowSafeZone((v) => !v)}
                  title="Hiện/ẩn vùng an toàn TikTok"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant={showGrid ? "secondary" : "ghost"}
                  className="h-7 w-7"
                  onClick={() => setShowGrid((v) => !v)}
                  title="Hiện/ẩn lưới căn giữa"
                >
                  <Grid3x3 className="h-3.5 w-3.5" />
                </Button>
              </>
            )}
            {stageMode === "mp4" && previewDirty && previewUrl && (
              <Badge variant="warning">Cần dựng lại</Badge>
            )}
          </div>
        </div>

        {stageMode === "live" ? (
          <>
            <div className="relative rounded-xl border shadow-sm overflow-hidden bg-zinc-900">
              <canvas
                ref={canvasRef}
                width={270}
                height={480}
                className="block"
              />
              {showGrid && (
                <div className="pointer-events-none absolute inset-0">
                  <div className="absolute inset-y-0 left-1/2 w-px bg-white/25" />
                  <div className="absolute inset-x-0 top-1/2 h-px bg-white/25" />
                  <div className="absolute inset-y-0 left-1/3 w-px bg-white/10" />
                  <div className="absolute inset-y-0 left-2/3 w-px bg-white/10" />
                </div>
              )}
              {showSafeZone && (
                <>
                  <div className="pointer-events-none absolute inset-x-0 top-0 h-[9%] border-b border-dashed border-cyan-400/50 bg-cyan-500/10 flex items-end justify-center pb-0.5">
                    <span className="text-[8px] text-cyan-200/80 uppercase">Tai thỏ / Tìm kiếm</span>
                  </div>
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[17%] border-t border-dashed border-rose-400/60 bg-rose-500/10 flex items-start justify-center pt-0.5">
                    <span className="text-[8px] text-rose-200/80 uppercase">Mô tả / Tương tác TikTok</span>
                  </div>
                </>
              )}
            </div>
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
