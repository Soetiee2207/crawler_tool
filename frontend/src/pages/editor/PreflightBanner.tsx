import { CheckCircle2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type { PreflightReport } from "@/types";

export function PreflightBanner({ preflight }: { preflight: PreflightReport }) {
  return (
    <Card className={preflight.ok ? "border-emerald-300 dark:border-emerald-800" : "border-amber-300 dark:border-amber-800"}>
      <CardContent className="p-3 space-y-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={preflight.ok ? "success" : "warning"}>
            <CheckCircle2 className="h-3 w-3" />
            {preflight.ok ? "Preflight Đạt" : `${preflight.warnings.length} Cảnh báo`}
          </Badge>
          <Badge variant="outline">
            Tổng: {preflight.predicted_total_duration}s (TTS cuối: {preflight.last_tts_end_time}s)
          </Badge>
          <Badge variant={preflight.geometry.overlaps.length ? "destructive" : "success"}>
            Overlap: {preflight.geometry.overlaps.length}
          </Badge>
          <Badge variant="outline">
            Cảnh: {preflight.scenes.length} · Audio meme/SFX: {preflight.audio_peaks.length}
          </Badge>
        </div>
        {preflight.scenes.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {preflight.scenes.map((sc) => (
              <Badge key={sc.scene_id} variant="outline" className="text-[11px] font-normal">
                #{sc.index}: {sc.audio_owner_after_tts || "none"}
                {sc.meme_start != null ? ` · meme@${sc.meme_start}s (tts@${sc.tts_end}s)` : ""}
              </Badge>
            ))}
          </div>
        )}
        {preflight.warnings.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {preflight.warnings.map((w, idx) => (
              <Badge key={idx} variant="warning">{w.message}</Badge>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
