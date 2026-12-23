import { useState } from "react";
import {
  Eye,
  Film,
  Loader2,
  Music,
  Palette,
  Play,
  Plus,
  ShieldCheck,
  Sliders,
  Trash2,
  Volume2,
} from "lucide-react";
import { CaptionHashtagsBox } from "@/components/shared/CaptionHashtagsBox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { materialFileUrl } from "@/lib/api";
import type {
  AffiliateDraftSummary,
  AffiliateExtraText,
  AffiliateSceneDraft,
  AffiliateSubtitleStyle,
  AffiliateVaultItem,
  MaterialsBundle,
  SfxAsset,
  VoiceInfo,
} from "@/types";
import { DEFAULT_SUBTITLE_STYLE } from "./AffiliatePhonePreview";

type InspectorTab = "scene" | "style" | "audio" | "export";
type LayoutPreset = "visual_subtitle" | "top_compact" | "center" | "bottom_compact";

const SPEED_PRESETS = [0.95, 1.0, 1.06, 1.12, 1.2];
const CTA_COLOR_PRESETS = [
  { label: "Vàng TikTok", bg: "#F59E0BE8", fg: "#111111" },
  { label: "Đỏ Sale", bg: "#EF4444EE", fg: "#FFFFFF" },
  { label: "Đen Trắng", bg: "#111111EE", fg: "#FFFFFF" },
  { label: "Xanh Mint", bg: "#10B981EE", fg: "#111111" },
];

interface AffiliateInspectorProps {
  draft: AffiliateDraftSummary["draft"];
  activeScene: AffiliateSceneDraft | undefined;
  activeSceneIndex: number;
  reviewImages: AffiliateVaultItem[];
  music: MaterialsBundle["music"];
  sfxAssets: SfxAsset[];
  voices: VoiceInfo[];
  voice: string;
  defaultVoice: string;
  preset: LayoutPreset;
  approvedCount: number;
  priceToday: string;
  canRender: boolean;
  previewing: boolean;
  rendering: boolean;
  testingTts: boolean;
  preflightInfo: string | null;
  onUpdateDraft: (next: AffiliateDraftSummary["draft"]) => void;
  onUpdateScene: (sceneId: string, patch: Partial<AffiliateSceneDraft>) => void;
  onVoiceChange: (v: string) => void;
  onPresetChange: (p: LayoutPreset) => void;
  onPlaySceneTts: (scene: AffiliateSceneDraft) => void;
  onPlayAudioUrl: (url: string, volume?: number) => void;
  onPreflight: () => void;
  onPreview: () => void;
  onRender: () => void;
}

export function AffiliateInspector({
  draft,
  activeScene,
  activeSceneIndex,
  reviewImages,
  music,
  sfxAssets,
  voices,
  voice,
  defaultVoice,
  preset,
  approvedCount,
  priceToday,
  canRender,
  previewing,
  rendering,
  testingTts,
  preflightInfo,
  onUpdateDraft,
  onUpdateScene,
  onVoiceChange,
  onPresetChange,
  onPlaySceneTts,
  onPlayAudioUrl,
  onPreflight,
  onPreview,
  onRender,
}: AffiliateInspectorProps) {
  const [tab, setTab] = useState<InspectorTab>("scene");

  const st: AffiliateSubtitleStyle = { ...DEFAULT_SUBTITLE_STYLE, ...(draft.subtitle_style || {}) };
  const updateStyle = (patch: Partial<AffiliateSubtitleStyle>) =>
    onUpdateDraft({ ...draft, subtitle_style: { ...st, ...patch } });

  const femaleVoices = voices.filter((v) => /female|nữ|nu/i.test(v.gender || ""));
  const maleVoices = voices.filter((v) => /male|nam/i.test(v.gender || "") && !/female/i.test(v.gender || ""));
  const otherVoices = voices.filter((v) => !femaleVoices.includes(v) && !maleVoices.includes(v));
  const transitionSfx = sfxAssets.filter((s) => s.category === "transition" || !s.category);

  const bgmVolume = draft.bgm_volume ?? 0.16;
  const sfxVolume = draft.sfx_volume ?? 0.28;
  const autoDucking = draft.auto_ducking ?? false;
  const speed = draft.speed ?? 1.06;
  const gap = draft.gap ?? 0.25;
  const extraTexts = draft.extra_texts || [];

  const renderVoiceOptions = () => (
    <>
      {femaleVoices.length > 0 && (
        <optgroup label="Giọng Nữ — Thời trang / Mỹ phẩm">
          {femaleVoices.map((v) => (
            <option key={v.id} value={v.id}>
              [Nữ] {v.label}
            </option>
          ))}
        </optgroup>
      )}
      {maleVoices.length > 0 && (
        <optgroup label="Giọng Nam — Công nghệ / Gia dụng">
          {maleVoices.map((v) => (
            <option key={v.id} value={v.id}>
              [Nam] {v.label}
            </option>
          ))}
        </optgroup>
      )}
      {otherVoices.length > 0 && (
        <optgroup label="Giọng khác">
          {otherVoices.map((v) => (
            <option key={v.id} value={v.id}>
              {v.label}
            </option>
          ))}
        </optgroup>
      )}
    </>
  );

  const addExtraText = () => {
    if (!activeScene) return;
    const item: AffiliateExtraText = {
      id: `tx_${Date.now().toString(36)}`,
      scene_id: activeScene.id,
      text: "Test thực tế",
      position: "top-center",
      y_pct: 0.22,
      bg_color: "#111111CC",
      text_color: "#FFFFFF",
    };
    onUpdateDraft({ ...draft, extra_texts: [...extraTexts, item] });
  };

  return (
    <div className="rounded-xl border bg-card overflow-hidden flex flex-col">
      {/* Tab bar */}
      <div className="grid grid-cols-4 border-b bg-muted/30 text-[11px] font-medium">
        {(
          [
            { id: "scene", label: "Cảnh", icon: Sliders },
            { id: "style", label: "Chữ & CTA", icon: Palette },
            { id: "audio", label: "Âm thanh", icon: Volume2 },
            { id: "export", label: "Xuất", icon: Film },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`flex items-center justify-center gap-1 py-2.5 border-b-2 transition ${
                active
                  ? "border-primary text-primary bg-background"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Body */}
      <div className="p-3 space-y-3 text-xs max-h-[640px] overflow-y-auto">
        {tab === "scene" && activeScene && (
          <>
            <div className="flex items-center justify-between gap-2">
              <Badge>Cảnh {activeSceneIndex + 1}</Badge>
              <NativeSelect
                value={activeScene.beat}
                onChange={(e) =>
                  onUpdateScene(activeScene.id, { beat: e.target.value as AffiliateSceneDraft["beat"] })
                }
                className="h-7 text-[11px] w-28"
              >
                <option value="hook">hook</option>
                <option value="context">context</option>
                <option value="fact">fact</option>
                <option value="con">con</option>
                <option value="cta">cta</option>
              </NativeSelect>
            </div>

            {/* Badge Label */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-muted-foreground">Nhãn Pill trên</span>
                <span className={(activeScene.label || "").length > 28 ? "text-amber-600 font-semibold" : "text-muted-foreground"}>
                  {(activeScene.label || "").length}/28
                </span>
              </div>
              <Input
                value={activeScene.label}
                onChange={(e) => onUpdateScene(activeScene.id, { label: e.target.value })}
                placeholder="Cảnh báo trước khi mua"
                className="h-8 text-xs"
              />
            </div>

            {/* Subtitle Display */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-muted-foreground">Phụ đề hiển thị (≤2 dòng)</span>
                <button
                  type="button"
                  className="text-primary hover:underline text-[10px]"
                  onClick={() => onUpdateScene(activeScene.id, { tts_text: activeScene.display_text })}
                >
                  Đồng bộ → TTS
                </button>
              </div>
              <Textarea
                rows={2}
                value={activeScene.display_text}
                onChange={(e) => onUpdateScene(activeScene.id, { display_text: e.target.value })}
                className="text-xs"
              />
            </div>

            {/* TTS Text + Audition */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-muted-foreground">Giọng đọc TTS</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-6 px-2 text-[10px]"
                  disabled={testingTts}
                  onClick={() => onPlaySceneTts(activeScene)}
                >
                  {testingTts ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : <Play className="h-3 w-3 mr-1" />}
                  Nghe thử
                </Button>
              </div>
              <Textarea
                rows={2}
                value={activeScene.tts_text}
                onChange={(e) => onUpdateScene(activeScene.id, { tts_text: e.target.value })}
                className="text-xs"
              />
            </div>

            {/* Per-scene Voice Override */}
            <div className="space-y-1">
              <label className="text-[11px] text-muted-foreground">Giọng riêng cảnh này (tùy chọn)</label>
              <NativeSelect
                value={activeScene.voice_override || ""}
                onChange={(e) => onUpdateScene(activeScene.id, { voice_override: e.target.value || null })}
                className="h-8 text-[11px]"
              >
                <option value="">Theo giọng chung</option>
                {renderVoiceOptions()}
              </NativeSelect>
            </div>

            {/* Image & Ken Burns */}
            <div className="rounded-md border p-2.5 space-y-2 bg-muted/20">
              <div className="font-medium text-[11px]">Hình ảnh & Chuyển động Ken Burns</div>
              {reviewImages.length > 0 && (
                <div className="flex items-center gap-2">
                  <NativeSelect
                    value={activeScene.image_rel_path || ""}
                    onChange={(e) => onUpdateScene(activeScene.id, { image_rel_path: e.target.value || null })}
                    className="h-7 text-[11px] flex-1"
                  >
                    <option value="">Tự xoay vòng ảnh</option>
                    {reviewImages.map((img) => {
                      const rel = img.file_rel_path || `review_images/${img.video_id}.jpg`;
                      return (
                        <option key={img.video_id} value={rel}>
                          {img.creator_handle || img.video_id}
                        </option>
                      );
                    })}
                  </NativeSelect>
                  {activeScene.image_rel_path && (() => {
                    const matched = reviewImages.find((img) => img.file_rel_path === activeScene.image_rel_path);
                    return matched ? (
                      <img src={matched.file_url} alt="" className="h-7 w-7 rounded object-cover border shrink-0" />
                    ) : null;
                  })()}
                </div>
              )}

              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-muted-foreground">
                  <span>Mức Zoom (Ken Burns)</span>
                  <span className="tabular-nums font-medium text-foreground">
                    {(activeScene.zoom_end ?? 1.08).toFixed(2)}x
                  </span>
                </div>
                <input
                  type="range"
                  min={100}
                  max={118}
                  step={1}
                  value={Math.round((activeScene.zoom_end ?? 1.08) * 100)}
                  onChange={(e) => onUpdateScene(activeScene.id, { zoom_end: Number(e.target.value) / 100 })}
                  className="w-full accent-primary"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-muted-foreground">
                  <span>Độ rộng ảnh sản phẩm</span>
                  <span className="tabular-nums font-medium text-foreground">
                    {Math.round((activeScene.fg_width_frac ?? 0.8) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={70}
                  max={95}
                  step={1}
                  value={Math.round((activeScene.fg_width_frac ?? 0.8) * 100)}
                  onChange={(e) => onUpdateScene(activeScene.id, { fg_width_frac: Number(e.target.value) / 100 })}
                  className="w-full accent-primary"
                />
              </div>

              <label className="flex items-center gap-2 text-[11px] text-muted-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={activeScene.blur_bg ?? true}
                  onChange={(e) => onUpdateScene(activeScene.id, { blur_bg: e.target.checked })}
                />
                Nền mờ Gaussian blur cho ảnh ngang/vuông
              </label>
            </div>

            {/* Transition SFX */}
            <div className="space-y-1">
              <label className="text-[11px] text-muted-foreground">SFX chuyển cảnh</label>
              <div className="flex items-center gap-1.5">
                <NativeSelect
                  value={activeScene.sfx_id || ""}
                  onChange={(e) => onUpdateScene(activeScene.id, { sfx_id: e.target.value || null })}
                  className="h-8 text-[11px] flex-1"
                >
                  <option value="">Không dùng</option>
                  {transitionSfx.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.file_path}
                    </option>
                  ))}
                </NativeSelect>
                {activeScene.sfx_id && (() => {
                  const s = sfxAssets.find((x) => x.id === activeScene.sfx_id);
                  return s ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 w-8 p-0 shrink-0"
                      onClick={() => onPlayAudioUrl(materialFileUrl("sfx", s.file_path), sfxVolume)}
                      title="Nghe thử SFX"
                    >
                      <Play className="h-3 w-3" />
                    </Button>
                  ) : null;
                })()}
              </div>
            </div>
          </>
        )}

        {tab === "style" && (
          <>
            {/* Subtitle Style */}
            <div className="rounded-md border p-2.5 space-y-2 bg-muted/20">
              <div className="font-medium text-[11px]">Phụ đề sạch</div>
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-muted-foreground">
                  <span>Cỡ chữ</span>
                  <span className="tabular-nums font-medium text-foreground">{st.font_size}px</span>
                </div>
                <input
                  type="range"
                  min={32}
                  max={54}
                  step={1}
                  value={st.font_size}
                  onChange={(e) => updateStyle({ font_size: Number(e.target.value) })}
                  className="w-full accent-primary"
                />
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <label className="flex items-center justify-between border rounded px-2 py-1">
                  <span>Màu chữ</span>
                  <input
                    type="color"
                    value={st.text_color.slice(0, 7)}
                    onChange={(e) => updateStyle({ text_color: e.target.value })}
                    className="h-5 w-7 cursor-pointer bg-transparent"
                  />
                </label>
                <label className="flex items-center justify-between border rounded px-2 py-1">
                  <span>Màu nền</span>
                  <input
                    type="color"
                    value={st.bg_color.slice(0, 7)}
                    onChange={(e) => updateStyle({ bg_color: e.target.value })}
                    className="h-5 w-7 cursor-pointer bg-transparent"
                  />
                </label>
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-muted-foreground">
                  <span>Độ mờ nền (alpha)</span>
                  <span className="tabular-nums font-medium text-foreground">{Math.round(st.bg_alpha * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={92}
                  step={2}
                  value={Math.round(st.bg_alpha * 100)}
                  onChange={(e) => updateStyle({ bg_alpha: Number(e.target.value) / 100 })}
                  className="w-full accent-primary"
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-muted-foreground">
                  <span>Vị trí dọc (Y)</span>
                  <span className="tabular-nums font-medium text-foreground">{Math.round(st.y_pct * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={52}
                  max={78}
                  step={1}
                  value={Math.round(st.y_pct * 100)}
                  onChange={(e) => updateStyle({ y_pct: Number(e.target.value) / 100 })}
                  className="w-full accent-primary"
                />
              </div>
            </div>

            {/* Top Pill Badge */}
            <div className="rounded-md border p-2.5 space-y-2 bg-muted/20">
              <div className="flex items-center justify-between">
                <span className="font-medium text-[11px]">Nhãn Pill trên</span>
                <label className="flex items-center gap-1.5 text-[11px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={st.show_badge}
                    onChange={(e) => updateStyle({ show_badge: e.target.checked })}
                  />
                  Hiển thị
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <label className="flex items-center justify-between border rounded px-2 py-1">
                  <span>Nền</span>
                  <input
                    type="color"
                    value={st.badge_bg_color.slice(0, 7)}
                    onChange={(e) => updateStyle({ badge_bg_color: `${e.target.value}CC` })}
                    className="h-5 w-7 cursor-pointer bg-transparent"
                  />
                </label>
                <label className="flex items-center justify-between border rounded px-2 py-1">
                  <span>Chữ</span>
                  <input
                    type="color"
                    value={st.badge_text_color.slice(0, 7)}
                    onChange={(e) => updateStyle({ badge_text_color: e.target.value })}
                    className="h-5 w-7 cursor-pointer bg-transparent"
                  />
                </label>
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-muted-foreground">
                  <span>Vị trí dọc (Y)</span>
                  <span className="tabular-nums font-medium text-foreground">{Math.round(st.badge_y_pct * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={8}
                  max={20}
                  step={1}
                  value={Math.round(st.badge_y_pct * 100)}
                  onChange={(e) => updateStyle({ badge_y_pct: Number(e.target.value) / 100 })}
                  className="w-full accent-primary"
                />
              </div>
            </div>

            {/* Final-scene CTA Banner */}
            <div className="rounded-md border p-2.5 space-y-2 bg-muted/20">
              <div className="font-medium text-[11px]">Banner CTA cảnh cuối</div>
              <Input
                value={draft.cta_text}
                onChange={(e) => onUpdateDraft({ ...draft, cta_text: e.target.value })}
                placeholder={`👇 Nhấn giỏ hàng góc trái — Nay còn ${priceToday || "..."}`}
                className="h-8 text-xs"
              />
              <div className="flex flex-wrap gap-1">
                {CTA_COLOR_PRESETS.map((p) => (
                  <Button
                    key={p.label}
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-6 px-2 text-[10px]"
                    onClick={() => onUpdateDraft({ ...draft, cta_bg_color: p.bg, cta_text_color: p.fg })}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full mr-1 border"
                      style={{ backgroundColor: p.bg.slice(0, 7) }}
                    />
                    {p.label}
                  </Button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <NativeSelect
                  value={draft.cta_position || "bottom-left"}
                  onChange={(e) =>
                    onUpdateDraft({
                      ...draft,
                      cta_position: e.target.value as "bottom-left" | "bottom-center" | "bottom-right",
                    })
                  }
                  className="h-7 text-[11px]"
                >
                  <option value="bottom-left">Góc trái dưới</option>
                  <option value="bottom-center">Giữa dưới</option>
                  <option value="bottom-right">Góc phải dưới</option>
                </NativeSelect>
                <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
                  <span>Y: {Math.round((draft.cta_y_pct ?? 0.77) * 100)}%</span>
                  <input
                    type="range"
                    min={70}
                    max={83}
                    step={1}
                    value={Math.round((draft.cta_y_pct ?? 0.77) * 100)}
                    onChange={(e) => onUpdateDraft({ ...draft, cta_y_pct: Number(e.target.value) / 100 })}
                    className="flex-1 accent-primary"
                  />
                </div>
              </div>
            </div>

            {/* Extra free-text overlays */}
            <div className="rounded-md border p-2.5 space-y-2 bg-muted/20">
              <div className="flex items-center justify-between">
                <span className="font-medium text-[11px]">Chữ chèn thêm (cảnh này)</span>
                <Button type="button" size="sm" variant="outline" className="h-6 px-2 text-[10px]" onClick={addExtraText}>
                  <Plus className="h-3 w-3 mr-0.5" /> Thêm
                </Button>
              </div>
              {activeScene &&
                extraTexts
                  .filter((et) => et.scene_id === activeScene.id)
                  .map((et) => (
                    <div key={et.id} className="space-y-1.5 rounded border bg-background p-2">
                      <div className="flex items-center gap-1.5">
                        <Input
                          value={et.text}
                          onChange={(e) =>
                            onUpdateDraft({
                              ...draft,
                              extra_texts: extraTexts.map((x) =>
                                x.id === et.id ? { ...x, text: e.target.value } : x
                              ),
                            })
                          }
                          className="h-7 text-xs flex-1"
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 w-7 p-0 text-destructive"
                          onClick={() =>
                            onUpdateDraft({
                              ...draft,
                              extra_texts: extraTexts.filter((x) => x.id !== et.id),
                            })
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <NativeSelect
                          value={et.position}
                          onChange={(e) =>
                            onUpdateDraft({
                              ...draft,
                              extra_texts: extraTexts.map((x) =>
                                x.id === et.id
                                  ? { ...x, position: e.target.value as AffiliateExtraText["position"] }
                                  : x
                              ),
                            })
                          }
                          className="h-7 text-[10px]"
                        >
                          <option value="top-center">Trên giữa</option>
                          <option value="top-left">Trên trái</option>
                          <option value="top-right">Trên phải</option>
                          <option value="middle-center">Giữa màn</option>
                          <option value="bottom-center">Dưới giữa</option>
                        </NativeSelect>
                        <div className="flex items-center gap-1 text-[10px]">
                          <span>Y:{Math.round((et.y_pct ?? 0.22) * 100)}%</span>
                          <input
                            type="range"
                            min={10}
                            max={82}
                            step={1}
                            value={Math.round((et.y_pct ?? 0.22) * 100)}
                            onChange={(e) =>
                              onUpdateDraft({
                                ...draft,
                                extra_texts: extraTexts.map((x) =>
                                  x.id === et.id ? { ...x, y_pct: Number(e.target.value) / 100 } : x
                                ),
                              })
                            }
                            className="flex-1 accent-primary"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
            </div>
          </>
        )}

        {tab === "audio" && (
          <>
            {/* Global Voice */}
            <div className="space-y-1">
              <label className="text-[11px] font-medium">Giọng đọc chung</label>
              <NativeSelect
                value={voice}
                onChange={(e) => onVoiceChange(e.target.value)}
                className="h-8 text-xs"
              >
                <option value="">Mặc định ({defaultVoice || "tự động"})</option>
                {renderVoiceOptions()}
              </NativeSelect>
              <div className="text-[10px] text-muted-foreground">
                Gợi ý: <strong>Nữ</strong> cho thời trang/mỹ phẩm, <strong>Nam</strong> cho công nghệ/gia dụng.
              </div>
            </div>

            {/* Speed */}
            <div className="rounded-md border p-2.5 space-y-2 bg-muted/20">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium">Tốc độ giọng đọc</span>
                <span className="tabular-nums font-semibold">{speed.toFixed(2)}x</span>
              </div>
              <input
                type="range"
                min={85}
                max={135}
                step={1}
                value={Math.round(speed * 100)}
                onChange={(e) => onUpdateDraft({ ...draft, speed: Number(e.target.value) / 100 })}
                className="w-full accent-primary"
              />
              <div className="flex flex-wrap gap-1">
                {SPEED_PRESETS.map((sp) => (
                  <Button
                    key={sp}
                    type="button"
                    size="sm"
                    variant={Math.abs(speed - sp) < 0.01 ? "default" : "outline"}
                    className="h-6 px-2 text-[10px]"
                    onClick={() => onUpdateDraft({ ...draft, speed: sp })}
                  >
                    {sp}x
                  </Button>
                ))}
              </div>
              <div className="pt-1 space-y-1">
                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>Khoảng nghỉ giữa cảnh (gap)</span>
                  <span className="tabular-nums font-medium text-foreground">{gap.toFixed(2)}s</span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={80}
                  step={5}
                  value={Math.round(gap * 100)}
                  onChange={(e) => onUpdateDraft({ ...draft, gap: Number(e.target.value) / 100 })}
                  className="w-full accent-primary"
                />
              </div>
            </div>

            {/* BGM Mixer */}
            <div className="rounded-md border p-2.5 space-y-2 bg-muted/20">
              <div className="flex items-center justify-between">
                <span className="font-medium text-[11px] flex items-center gap-1">
                  <Music className="h-3.5 w-3.5" /> Nhạc nền (BGM)
                </span>
                <Badge variant={autoDucking ? "outline" : "success"} className="text-[10px]">
                  {autoDucking ? "Tự giảm" : "Chạy đều"}
                </Badge>
              </div>
              <div className="flex items-center gap-1.5">
                <NativeSelect
                  value={draft.bgm_path || ""}
                  onChange={(e) => onUpdateDraft({ ...draft, bgm_path: e.target.value || null })}
                  className="h-8 text-xs flex-1"
                >
                  <option value="">Không dùng nhạc nền</option>
                  {music.map((m) => (
                    <option key={m.path} value={m.path}>
                      {m.path}
                    </option>
                  ))}
                </NativeSelect>
                {draft.bgm_path && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 w-8 p-0 shrink-0"
                    onClick={() =>
                      onPlayAudioUrl(materialFileUrl("music", draft.bgm_path!), bgmVolume)
                    }
                    title="Nghe thử nhạc nền"
                  >
                    <Play className="h-3 w-3" />
                  </Button>
                )}
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-muted-foreground">
                  <span>Âm lượng nhạc nền</span>
                  <span className="tabular-nums font-medium text-foreground">{Math.round(bgmVolume * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={35}
                  step={1}
                  value={Math.round(bgmVolume * 100)}
                  onChange={(e) => onUpdateDraft({ ...draft, bgm_volume: Number(e.target.value) / 100 })}
                  className="w-full accent-primary"
                />
              </div>
              <label className="flex items-center gap-2 text-[11px] text-muted-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoDucking}
                  onChange={(e) => onUpdateDraft({ ...draft, auto_ducking: e.target.checked })}
                />
                Tự giảm nhạc khi có giọng nói (tắt = đều)
              </label>
            </div>

            {/* SFX Volume */}
            <div className="rounded-md border p-2.5 space-y-1 bg-muted/20">
              <div className="flex justify-between text-[11px]">
                <span className="font-medium">Âm lượng SFX chuyển cảnh</span>
                <span className="tabular-nums font-medium">{Math.round(sfxVolume * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={Math.round(sfxVolume * 100)}
                onChange={(e) => onUpdateDraft({ ...draft, sfx_volume: Number(e.target.value) / 100 })}
                className="w-full accent-primary"
              />
            </div>
          </>
        )}

        {tab === "export" && (
          <>
            <div className="flex items-center justify-between">
              <span>Nền sản phẩm 9:16:</span>
              {approvedCount > 0 ? (
                <Badge variant="success">{approvedCount} video B-roll</Badge>
              ) : reviewImages.length > 0 ? (
                <Badge variant="secondary">{reviewImages.length} ảnh (Ken Burns)</Badge>
              ) : (
                <Badge variant="destructive">Thiếu ảnh/video</Badge>
              )}
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-muted-foreground">Bố cục hiển thị</label>
              <NativeSelect
                value={preset}
                onChange={(e) => onPresetChange(e.target.value as LayoutPreset)}
                className="h-8 text-xs"
              >
                <option value="visual_subtitle">Visual-First bán hàng (khuyên dùng)</option>
                <option value="top_compact">Thẻ gọn trên (top_compact)</option>
                <option value="center">Thẻ giữa (center)</option>
                <option value="bottom_compact">Thẻ gọn dưới (bottom_compact)</option>
              </NativeSelect>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-muted-foreground">Watermark ghi đè (để trống = theo cấu hình, nhập khoảng trắng = tắt)</label>
              <Input
                value={draft.watermark_override ?? ""}
                onChange={(e) =>
                  onUpdateDraft({
                    ...draft,
                    watermark_override: e.target.value === "" ? null : e.target.value,
                  })
                }
                placeholder="Theo config mặc định"
                className="h-8 text-xs"
              />
            </div>

            <CaptionHashtagsBox
              caption={draft.caption || ""}
              hashtags={draft.hashtags || []}
              editable
              onChange={(caption, hashtags) => onUpdateDraft({ ...draft, caption, hashtags })}
            />

            {preflightInfo && (
              <div className="rounded border border-emerald-500/40 bg-emerald-500/10 p-2 text-[11px] text-emerald-700 dark:text-emerald-300">
                {preflightInfo}
              </div>
            )}

            {!canRender && (
              <div className="rounded border border-destructive/40 bg-destructive/5 p-2 text-[11px] text-destructive">
                Cần điền Giá hôm nay và có ít nhất 1 video B-roll hoặc 1 ảnh sản phẩm/review ở Bước 2.
              </div>
            )}

            <div className="space-y-2 pt-1">
              <Button size="sm" variant="outline" className="w-full" disabled={!canRender} onClick={onPreflight}>
                <ShieldCheck className="h-3.5 w-3.5 mr-1" /> Kiểm tra Preflight
              </Button>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" className="flex-1" disabled={!canRender || previewing} onClick={onPreview}>
                  {previewing ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : <Eye className="h-3.5 w-3.5 mr-1" />}
                  Preview MP4
                </Button>
                <Button size="sm" className="flex-1" disabled={!canRender || rendering} onClick={onRender}>
                  {rendering ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : <Film className="h-3.5 w-3.5 mr-1" />}
                  Xuất MP4
                </Button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
