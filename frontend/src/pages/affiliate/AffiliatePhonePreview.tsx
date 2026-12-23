import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Eye, Film, Grid3x3, Pause, Play, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type {
  AffiliateExtraText,
  AffiliateSceneDraft,
  AffiliateSubtitleStyle,
  AffiliateVaultItem,
} from "@/types";

export const DEFAULT_SUBTITLE_STYLE: AffiliateSubtitleStyle = {
  font_size: 44,
  text_color: "#FFFFFF",
  bg_color: "#0A0A0C",
  bg_alpha: 0.65,
  y_pct: 0.68,
  show_badge: true,
  badge_bg_color: "#111111CC",
  badge_text_color: "#FFFFFF",
  badge_y_pct: 0.11,
};

interface AffiliatePhonePreviewProps {
  scenes: AffiliateSceneDraft[];
  activeSceneIndex: number;
  sceneProgress?: number; // 0..1 inside active scene for smooth Ken Burns preview
  onSelectScene: (idx: number) => void;
  playing: boolean;
  onTogglePlay: () => void;
  currentTime: number;
  totalDuration: number;
  ctaText: string;
  ctaBgColor?: string;
  ctaTextColor?: string;
  ctaPosition?: "bottom-left" | "bottom-center" | "bottom-right";
  ctaYPct?: number;
  subtitleStyle?: AffiliateSubtitleStyle;
  extraTexts?: AffiliateExtraText[];
  watermark?: string;
  priceToday: string;
  reviewImages: AffiliateVaultItem[];
  preset: "visual_subtitle" | "top_compact" | "center" | "bottom_compact";
  previewUrl: string | null;
  productName: string;
}

function truncateBadge(text: string, maxChars = 28): string {
  const clean = (text || "").replace(/\s+/g, " ").trim();
  if (clean.length <= maxChars) return clean;
  const cut = clean.slice(0, maxChars - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > 4 ? cut.slice(0, space) : cut).trim()}…`;
}

function hexToRgba(hex: string, alpha?: number): string {
  const c = (hex || "").trim().replace(/^#/, "");
  if (c.length === 8) {
    const r = parseInt(c.slice(0, 2), 16);
    const g = parseInt(c.slice(2, 4), 16);
    const b = parseInt(c.slice(4, 6), 16);
    const a = alpha !== undefined ? alpha : parseInt(c.slice(6, 8), 16) / 255;
    return `rgba(${r},${g},${b},${a.toFixed(2)})`;
  }
  if (c.length === 6) {
    const r = parseInt(c.slice(0, 2), 16);
    const g = parseInt(c.slice(2, 4), 16);
    const b = parseInt(c.slice(4, 6), 16);
    return `rgba(${r},${g},${b},${(alpha ?? 1).toFixed(2)})`;
  }
  return `rgba(10,10,12,${(alpha ?? 0.65).toFixed(2)})`;
}

function fmtSec(s: number): string {
  const safe = Math.max(0, s);
  const m = Math.floor(safe / 60);
  const sec = Math.floor(safe % 60);
  const ds = Math.floor((safe % 1) * 10);
  return `${m}:${sec.toString().padStart(2, "0")}.${ds}`;
}

export function AffiliatePhonePreview({
  scenes,
  activeSceneIndex,
  sceneProgress = 0,
  onSelectScene,
  playing,
  onTogglePlay,
  currentTime,
  totalDuration,
  ctaText,
  ctaBgColor = "#F59E0BE8",
  ctaTextColor = "#111111",
  ctaPosition = "bottom-left",
  ctaYPct = 0.77,
  subtitleStyle = DEFAULT_SUBTITLE_STYLE,
  extraTexts = [],
  watermark = "",
  priceToday,
  reviewImages,
  preset,
  previewUrl,
  productName,
}: AffiliatePhonePreviewProps) {
  const [mode, setMode] = useState<"instant" | "mp4">("instant");
  const [showSafeZone, setShowSafeZone] = useState(true);
  const [showGrid, setShowGrid] = useState(false);

  // Auto-switch to MP4 tab when a new rendered preview video arrives
  useEffect(() => {
    if (previewUrl) setMode("mp4");
  }, [previewUrl]);

  const safeIdx = Math.max(0, Math.min(scenes.length - 1, activeSceneIndex));
  const scene = scenes[safeIdx];
  const st = { ...DEFAULT_SUBTITLE_STYLE, ...subtitleStyle };

  const lastCtaIdx = (() => {
    for (let i = scenes.length - 1; i >= 0; i--) {
      if (scenes[i].beat === "cta") return i;
    }
    return scenes.length - 1;
  })();
  const isCtaScene = safeIdx === lastCtaIdx;

  const matchedImg = (() => {
    if (!scene) return undefined;
    if (scene.image_rel_path) {
      const found = reviewImages.find((img) => img.file_rel_path === scene.image_rel_path);
      if (found) return found.file_url;
    }
    if (reviewImages.length > 0) {
      return reviewImages[safeIdx % reviewImages.length].file_url;
    }
    return undefined;
  })();

  const zoomEnd = scene?.zoom_end ?? 1.08;
  const blurBg = scene?.blur_bg ?? true;
  const fgWidthPct = Math.round(Math.min(0.95, Math.max(0.7, scene?.fg_width_frac ?? 0.8)) * 100);
  const liveScale = 1 + (zoomEnd - 1) * Math.min(1, Math.max(0, sceneProgress));

  const displayCta =
    ctaText.trim() || `👇 Nhấn giỏ hàng góc trái — Nay còn ${priceToday.trim() || "..."}`;
  const badgeText = truncateBadge(scene?.label || (priceToday ? `Giá hôm nay: ${priceToday}` : ""), 28);
  const sceneExtraTexts = scene ? extraTexts.filter((et) => et.scene_id === scene.id && et.text.trim()) : [];

  const subFontPx = Math.max(8, Math.round((st.font_size / 44) * 11));
  const ctaAlignClass =
    ctaPosition === "bottom-center"
      ? "left-1/2 -translate-x-1/2"
      : ctaPosition === "bottom-right"
      ? "right-2.5"
      : "left-2.5";

  return (
    <div className="space-y-2">
      {/* Mode switcher + guides */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="inline-flex rounded-md border bg-muted/40 p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setMode("instant")}
            className={`inline-flex items-center gap-1 rounded px-2 py-1 font-medium transition ${
              mode === "instant" ? "bg-background shadow-sm text-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Eye className="h-3 w-3" /> Live Stage
          </button>
          <button
            type="button"
            onClick={() => setMode("mp4")}
            disabled={!previewUrl}
            className={`inline-flex items-center gap-1 rounded px-2 py-1 font-medium transition disabled:opacity-40 ${
              mode === "mp4" ? "bg-background shadow-sm text-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Film className="h-3 w-3" /> Video MP4
          </button>
        </div>

        {mode === "instant" && (
          <div className="flex items-center gap-1">
            <Button
              type="button"
              size="sm"
              variant={showSafeZone ? "secondary" : "ghost"}
              className="h-7 px-1.5 text-[10px]"
              onClick={() => setShowSafeZone((v) => !v)}
              title="Hiện/ẩn vùng an toàn TikTok"
            >
              <ShieldCheck className="h-3 w-3" />
            </Button>
            <Button
              type="button"
              size="sm"
              variant={showGrid ? "secondary" : "ghost"}
              className="h-7 px-1.5 text-[10px]"
              onClick={() => setShowGrid((v) => !v)}
              title="Hiện/ẩn lưới căn giữa"
            >
              <Grid3x3 className="h-3 w-3" />
            </Button>
          </div>
        )}
      </div>

      {/* 9:16 Stage */}
      {mode === "mp4" && previewUrl ? (
        <video src={previewUrl} controls className="w-full rounded-lg border bg-black aspect-[9/16]" />
      ) : (
        <div className="relative w-full aspect-[9/16] rounded-xl border border-zinc-800 bg-zinc-950 overflow-hidden select-none shadow-inner">
          {/* Background + centered product image with Ken Burns scale */}
          {matchedImg ? (
            <div
              className="absolute inset-0 transition-transform duration-100 ease-linear"
              style={{ transform: `scale(${liveScale.toFixed(4)})` }}
            >
              {blurBg && (
                <>
                  <img
                    src={matchedImg}
                    alt=""
                    className="absolute inset-0 h-full w-full object-cover blur-xl scale-110 opacity-65"
                  />
                  <div className="absolute inset-0 bg-black/25" />
                </>
              )}
              <div className="absolute inset-x-0 top-[16%] bottom-[38%] flex items-center justify-center">
                <img
                  src={matchedImg}
                  alt={productName}
                  style={{ width: `${fgWidthPct}%` }}
                  className="max-h-full rounded-xl object-contain shadow-2xl border border-white/10"
                />
              </div>
            </div>
          ) : (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-zinc-500 px-6 text-center text-[11px]">
              Chưa có ảnh xem trước.
              <span className="mt-1 opacity-75">Khi xuất sẽ dùng B-roll Vault hoặc ảnh Bước 2.</span>
            </div>
          )}

          {/* Alignment grid */}
          {showGrid && (
            <div className="pointer-events-none absolute inset-0">
              <div className="absolute inset-y-0 left-1/2 w-px bg-white/20" />
              <div className="absolute inset-x-0 top-1/2 h-px bg-white/20" />
              <div className="absolute inset-y-0 left-1/3 w-px bg-white/10" />
              <div className="absolute inset-y-0 left-2/3 w-px bg-white/10" />
            </div>
          )}

          {/* TikTok safe zones */}
          {showSafeZone && (
            <>
              <div className="pointer-events-none absolute inset-x-0 top-0 h-[9%] border-b border-dashed border-cyan-400/50 bg-cyan-500/10 flex items-end justify-center pb-0.5">
                <span className="text-[8px] tracking-wide text-cyan-200/80 uppercase">Tai thỏ / Tìm kiếm</span>
              </div>
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[17%] border-t border-dashed border-rose-400/60 bg-rose-500/10 flex items-start justify-center pt-0.5">
                <span className="text-[8px] tracking-wide text-rose-200/80 uppercase">Mô tả / Giỏ hàng TikTok</span>
              </div>
            </>
          )}

          {/* Layout preview */}
          {preset === "visual_subtitle" ? (
            <>
              {st.show_badge && badgeText && (
                <div
                  className="absolute inset-x-4 flex justify-center -translate-y-1/2"
                  style={{ top: `${Math.round(st.badge_y_pct * 100)}%` }}
                >
                  <div
                    className="rounded-full border border-white/25 px-3 py-1 text-[10px] font-bold shadow-md max-w-[92%] truncate"
                    style={{
                      backgroundColor: hexToRgba(st.badge_bg_color),
                      color: st.badge_text_color || "#FFFFFF",
                    }}
                  >
                    {badgeText}
                  </div>
                </div>
              )}

              {scene && (
                <div
                  className="absolute inset-x-3 flex justify-center -translate-y-1/2"
                  style={{ top: `${Math.round(st.y_pct * 100)}%` }}
                >
                  <div
                    className="rounded-xl px-3 py-1.5 text-center leading-snug font-bold shadow-lg line-clamp-2 max-w-[96%]"
                    style={{
                      fontSize: `${subFontPx}px`,
                      backgroundColor: st.bg_alpha > 0 ? hexToRgba(st.bg_color, st.bg_alpha) : "transparent",
                      color: st.text_color || "#FFFFFF",
                      textShadow: st.bg_alpha < 0.35 ? "0 1px 4px rgba(0,0,0,0.95)" : undefined,
                    }}
                  >
                    {scene.display_text || "Nhập phụ đề cảnh này..."}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div
              className={`absolute inset-x-4 flex justify-center ${
                preset === "top_compact"
                  ? "top-[12%]"
                  : preset === "bottom_compact"
                  ? "bottom-[26%]"
                  : "top-[38%]"
              }`}
            >
              <div className="w-full rounded-lg bg-white/95 text-zinc-900 p-2.5 shadow-xl text-[10px] space-y-1">
                <div className="flex items-center justify-between gap-1">
                  <span className="font-bold truncate">{productName || "Sản phẩm"}</span>
                  {badgeText && (
                    <span className="shrink-0 rounded bg-zinc-200 px-1.5 py-0.5 text-[8px] font-semibold">
                      {badgeText}
                    </span>
                  )}
                </div>
                <div className="leading-snug">{scene?.display_text || "Nội dung thẻ..."}</div>
              </div>
            </div>
          )}

          {/* Extra free-text overlays */}
          {sceneExtraTexts.map((et) => {
            const topPct =
              et.y_pct != null
                ? Math.round(et.y_pct * 100)
                : et.position.startsWith("top")
                ? 22
                : et.position.startsWith("middle")
                ? 48
                : 82;
            const alignCls = et.position.endsWith("left")
              ? "left-3"
              : et.position.endsWith("right")
              ? "right-3"
              : "left-1/2 -translate-x-1/2";
            return (
              <div
                key={et.id}
                className={`absolute ${alignCls} max-w-[80%] rounded-md border border-white/25 px-2 py-0.5 text-[9px] font-bold shadow-md truncate`}
                style={{
                  top: `${topPct}%`,
                  backgroundColor: hexToRgba(et.bg_color),
                  color: et.text_color || "#FFFFFF",
                }}
              >
                {et.text}
              </div>
            );
          })}

          {/* Final-scene CTA banner only on last CTA scene */}
          {isCtaScene && (
            <div
              className={`absolute ${ctaAlignClass} max-w-[84%]`}
              style={{ top: `${Math.round(ctaYPct * 100)}%` }}
            >
              <div
                className="rounded-lg border border-white/30 px-2.5 py-1 text-[9.5px] font-extrabold shadow-lg truncate"
                style={{
                  backgroundColor: hexToRgba(ctaBgColor),
                  color: ctaTextColor || "#111111",
                }}
              >
                {displayCta}
              </div>
            </div>
          )}

          {/* Watermark */}
          {watermark && (
            <div className="pointer-events-none absolute inset-x-0 bottom-[13%] flex justify-center">
              <span className="text-[9px] font-bold text-white/55 drop-shadow">{watermark}</span>
            </div>
          )}
        </div>
      )}

      {/* Playback controls + scene scrubber */}
      {scenes.length > 0 && mode === "instant" && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-1.5 text-[11px]">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 px-2"
              disabled={safeIdx <= 0}
              onClick={() => onSelectScene(safeIdx - 1)}
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              size="sm"
              variant={playing ? "destructive" : "default"}
              className="h-7 px-3 text-[11px] flex-1"
              onClick={onTogglePlay}
            >
              {playing ? <Pause className="h-3 w-3 mr-1" /> : <Play className="h-3 w-3 mr-1" />}
              {playing ? "Tạm dừng" : "Phát Storyboard"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 px-2"
              disabled={safeIdx >= scenes.length - 1}
              onClick={() => onSelectScene(safeIdx + 1)}
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
          <div className="flex items-center justify-between text-[10px] text-muted-foreground tabular-nums px-0.5">
            <span>
              {fmtSec(currentTime)} / {fmtSec(totalDuration)}
            </span>
            <span className="flex items-center gap-1">
              <Badge variant="outline" className="text-[9px] px-1 py-0">
                Cảnh {safeIdx + 1}/{scenes.length}
              </Badge>
              {scene && (
                <Badge variant={isCtaScene ? "default" : "secondary"} className="text-[9px] px-1 py-0">
                  {scene.beat}
                </Badge>
              )}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
