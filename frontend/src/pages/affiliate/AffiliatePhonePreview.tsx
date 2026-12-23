import { useState } from "react";
import { ChevronLeft, ChevronRight, Eye, Film, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { AffiliateSceneDraft, AffiliateVaultItem } from "@/types";

interface AffiliatePhonePreviewProps {
  scenes: AffiliateSceneDraft[];
  activeSceneIndex: number;
  onSelectScene: (idx: number) => void;
  ctaText: string;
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

export function AffiliatePhonePreview({
  scenes,
  activeSceneIndex,
  onSelectScene,
  ctaText,
  priceToday,
  reviewImages,
  preset,
  previewUrl,
  productName,
}: AffiliatePhonePreviewProps) {
  const [mode, setMode] = useState<"instant" | "mp4">("instant");
  const [showSafeZone, setShowSafeZone] = useState(true);

  const safeIdx = Math.max(0, Math.min(scenes.length - 1, activeSceneIndex));
  const scene = scenes[safeIdx];

  // Determine whether CTA banner appears on this scene (same rule as build_spec.py)
  const lastCtaIdx = (() => {
    for (let i = scenes.length - 1; i >= 0; i--) {
      if (scenes[i].beat === "cta") return i;
    }
    return scenes.length - 1;
  })();
  const isCtaScene = safeIdx === lastCtaIdx;

  // Match background image for instant preview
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

  const displayCta =
    ctaText.trim() || `👇 Nhấn giỏ hàng góc trái — Nay còn ${priceToday.trim() || "..."}`;
  const badgeText = truncateBadge(scene?.label || (priceToday ? `Giá hôm nay: ${priceToday}` : ""), 28);

  return (
    <div className="space-y-2">
      {/* Mode switcher + Safe zone toggle */}
      <div className="flex items-center justify-between gap-1.5">
        <div className="inline-flex rounded-md border bg-muted/40 p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setMode("instant")}
            className={`inline-flex items-center gap-1 rounded px-2 py-1 font-medium transition ${
              mode === "instant" ? "bg-background shadow-sm text-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Eye className="h-3 w-3" /> Bố cục tức thì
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
          <Button
            type="button"
            size="sm"
            variant={showSafeZone ? "secondary" : "ghost"}
            className="h-7 px-2 text-[10px]"
            onClick={() => setShowSafeZone((v) => !v)}
            title="Hiện/ẩn lưới vùng an toàn TikTok"
          >
            <ShieldCheck className="h-3 w-3 mr-1" /> Vùng an toàn
          </Button>
        )}
      </div>

      {/* 9:16 Stage */}
      {mode === "mp4" && previewUrl ? (
        <video src={previewUrl} controls className="w-full rounded-lg border bg-black aspect-[9/16]" />
      ) : (
        <div className="relative w-full aspect-[9/16] rounded-xl border border-zinc-800 bg-zinc-950 overflow-hidden select-none shadow-inner">
          {/* Blurred background + crisp centered product image */}
          {matchedImg ? (
            <>
              <img
                src={matchedImg}
                alt=""
                className="absolute inset-0 h-full w-full object-cover blur-xl scale-110 opacity-65"
              />
              <div className="absolute inset-0 bg-black/25" />
              <div className="absolute inset-x-[10%] top-[16%] bottom-[38%] flex items-center justify-center">
                <img
                  src={matchedImg}
                  alt={productName}
                  className="max-h-full max-w-full rounded-xl object-contain shadow-2xl border border-white/10"
                />
              </div>
            </>
          ) : (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-zinc-500 px-6 text-center text-[11px]">
              Chưa có ảnh xem trước.
              <span className="mt-1 opacity-75">Khi xuất video sẽ dùng B-roll Vault hoặc ảnh Bước 2.</span>
            </div>
          )}

          {/* TikTok safe zone overlays */}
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

          {/* Visual-First Layout Preview */}
          {preset === "visual_subtitle" ? (
            <>
              {badgeText && (
                <div className="absolute inset-x-4 top-[11%] flex justify-center">
                  <div className="rounded-full bg-zinc-950/80 border border-white/25 px-3 py-1 text-[10px] font-bold text-white shadow-md max-w-[92%] truncate">
                    {badgeText}
                  </div>
                </div>
              )}

              {scene && (
                <div className="absolute inset-x-3 top-[64%] bottom-[26%] flex items-center justify-center">
                  <div className="rounded-xl bg-black/65 px-3 py-1.5 text-center text-[11px] leading-snug font-bold text-white shadow-lg line-clamp-2 max-w-[96%]">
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

          {/* Final-scene CTA banner only on last CTA scene */}
          {isCtaScene && (
            <div className="absolute left-2.5 top-[77%] max-w-[82%]">
              <div className="rounded-lg bg-amber-500/95 text-zinc-950 border border-white/30 px-2.5 py-1 text-[9.5px] font-extrabold shadow-lg truncate">
                {displayCta}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Scene scrubber */}
      {scenes.length > 0 && mode === "instant" && (
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2"
            disabled={safeIdx <= 0}
            onClick={() => onSelectScene(safeIdx - 1)}
          >
            <ChevronLeft className="h-3.5 w-3.5" /> Trước
          </Button>
          <div className="flex items-center gap-1.5">
            <Badge variant="outline" className="text-[10px]">
              Cảnh {safeIdx + 1}/{scenes.length}
            </Badge>
            {scene && (
              <Badge variant={isCtaScene ? "default" : "secondary"} className="text-[10px]">
                {scene.beat}
              </Badge>
            )}
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2"
            disabled={safeIdx >= scenes.length - 1}
            onClick={() => onSelectScene(safeIdx + 1)}
          >
            Sau <ChevronRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}
    </div>
  );
}
