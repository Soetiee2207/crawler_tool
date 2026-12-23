import { useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Copy,
  Eye,
  Film,
  Loader2,
  Music,
  Plus,
  Save,
  ShieldAlert,
  Sparkles,
  Trash2,
} from "lucide-react";
import { CaptionHashtagsBox } from "@/components/shared/CaptionHashtagsBox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type {
  AffiliateDraftSummary,
  AffiliateSceneDraft,
  AffiliateVaultItem,
  MaterialsBundle,
  SfxAsset,
  VoiceInfo,
} from "@/types";
import { AffiliatePhonePreview } from "./AffiliatePhonePreview";

type LayoutPreset = "visual_subtitle" | "top_compact" | "center" | "bottom_compact";

interface ScriptRenderStepProps {
  draftSummary: AffiliateDraftSummary | null;
  reviewImages: AffiliateVaultItem[];
  music: MaterialsBundle["music"];
  sfxAssets: SfxAsset[];
  extraNote: string;
  onExtraNoteChange: (v: string) => void;
  directing: boolean;
  savingDraft: boolean;
  preset: LayoutPreset;
  onPresetChange: (p: LayoutPreset) => void;
  voices: VoiceInfo[];
  voice: string;
  defaultVoice: string;
  onVoiceChange: (v: string) => void;
  approvedCount: number;
  priceToday: string;
  previewUrl: string | null;
  previewing: boolean;
  rendering: boolean;
  onDirect: () => void;
  onUpdateDraft: (next: AffiliateDraftSummary["draft"]) => void;
  onSaveDraft: (draft: AffiliateDraftSummary["draft"]) => void;
  onPreview: () => void;
  onRender: () => void;
}

const SPEED_PRESETS = [0.95, 1.0, 1.06, 1.12, 1.2];

function countWords(text: string): number {
  return (text || "").trim().split(/\s+/).filter(Boolean).length;
}

function estimateSceneSeconds(sc: AffiliateSceneDraft, speed: number): number {
  const words = Math.max(2, countWords(sc.tts_text || sc.display_text));
  return Math.round((words / (3.0 * Math.max(0.85, speed)) + 0.35) * 10) / 10;
}

function makeBlankScene(afterBeat: AffiliateSceneDraft["beat"]): AffiliateSceneDraft {
  const id = `sc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  return {
    id,
    beat: afterBeat === "cta" ? "fact" : "fact",
    label: "Điểm nổi bật",
    display_text: "Nội dung phụ đề ngắn gọn...",
    tts_text: "Nội dung phụ đề ngắn gọn.",
    voice_role: "narrator",
    meme_id: null,
    meme_trigger: "after_tts",
    sfx_id: null,
    image_rel_path: null,
  };
}

export function ScriptRenderStep({
  draftSummary,
  reviewImages,
  music,
  sfxAssets,
  extraNote,
  onExtraNoteChange,
  directing,
  savingDraft,
  preset,
  onPresetChange,
  voices,
  voice,
  defaultVoice,
  onVoiceChange,
  approvedCount,
  priceToday,
  previewUrl,
  previewing,
  rendering,
  onDirect,
  onUpdateDraft,
  onSaveDraft,
  onPreview,
  onRender,
}: ScriptRenderStepProps) {
  const [activeSceneIdx, setActiveSceneIdx] = useState(0);

  const hasBgReady = approvedCount > 0 || reviewImages.length > 0;
  const canRender = hasBgReady && priceToday.trim().length > 0 && !!draftSummary;

  const femaleVoices = voices.filter((v) => /female|nữ|nu/i.test(v.gender || ""));
  const maleVoices = voices.filter((v) => /male|nam/i.test(v.gender || "") && !/female/i.test(v.gender || ""));
  const otherVoices = voices.filter((v) => !femaleVoices.includes(v) && !maleVoices.includes(v));
  const transitionSfx = sfxAssets.filter((s) => s.category === "transition" || !s.category);

  const draft = draftSummary?.draft;
  const scenes = draft?.scenes || [];
  const bgmVolume = draft?.bgm_volume ?? 0.16;
  const autoDucking = draft?.auto_ducking ?? false;
  const speed = draft?.speed ?? 1.06;

  const liveWordCount = scenes.reduce((acc, sc) => acc + countWords(sc.tts_text || sc.display_text), 0);
  const liveDuration = Math.round(scenes.reduce((acc, sc) => acc + estimateSceneSeconds(sc, speed), 0) * 10) / 10;

  const updateScenes = (nextScenes: AffiliateSceneDraft[], nextIdx?: number) => {
    if (!draft) return;
    onUpdateDraft({ ...draft, scenes: nextScenes });
    if (nextIdx !== undefined) {
      setActiveSceneIdx(Math.max(0, Math.min(nextScenes.length - 1, nextIdx)));
    }
  };

  const handleAddScene = (insertAfter?: number) => {
    if (!draft) return;
    const target = insertAfter !== undefined ? insertAfter : scenes.length - 1;
    const refBeat = scenes[target]?.beat ?? "fact";
    const created = makeBlankScene(refBeat);
    const next = [...scenes];
    next.splice(target + 1, 0, created);
    updateScenes(next, target + 1);
  };

  const handleDuplicate = (idx: number) => {
    const src = scenes[idx];
    if (!src) return;
    const dup: AffiliateSceneDraft = {
      ...src,
      id: `sc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    };
    const next = [...scenes];
    next.splice(idx + 1, 0, dup);
    updateScenes(next, idx + 1);
  };

  const handleMove = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= scenes.length) return;
    const next = [...scenes];
    [next[idx], next[target]] = [next[target], next[idx]];
    updateScenes(next, target);
  };

  const handleDelete = (idx: number) => {
    if (scenes.length <= 1) return;
    const next = scenes.filter((_, i) => i !== idx);
    updateScenes(next, Math.min(idx, next.length - 1));
  };

  return (
    <div className="space-y-3">
      {/* Top AI bar */}
      <Card>
        <CardContent className="p-3 flex flex-wrap items-center gap-2">
          <Input
            value={extraNote}
            onChange={(e) => onExtraNoteChange(e.target.value)}
            placeholder="Yêu cầu thêm cho AI Fusion (tùy chọn)..."
            className="h-8 flex-1 min-w-[220px] text-xs"
          />
          <Button size="sm" onClick={onDirect} disabled={directing}>
            {directing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            AI Tạo Kịch bản Fusion
          </Button>
          {draft && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => onSaveDraft(draft)}
              disabled={savingDraft}
            >
              {savingDraft ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              Lưu chỉnh sửa
            </Button>
          )}
        </CardContent>
      </Card>

      {draftSummary && draft && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          {/* LEFT: Interactive Scene Editor */}
          <div className="xl:col-span-7 space-y-3">
            {draftSummary.risky_claims.length > 0 && (
              <Card className="border-amber-500/60 bg-amber-50/40 dark:bg-amber-950/20">
                <CardContent className="p-3 space-y-1 text-xs">
                  <div className="font-medium flex items-center gap-1.5 text-amber-700 dark:text-amber-300">
                    <ShieldAlert className="h-4 w-4" /> Phát hiện từ khóa rủi ro TikTok Shop:
                  </div>
                  {draftSummary.risky_claims.map((h, i) => (
                    <div key={i} className="text-[11px]">
                      • Cảnh #{h.scene_index}: "<strong>{h.matched_phrase}</strong>" → {h.suggestion}
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}

            {draftSummary.warnings.length > 0 && (
              <Card className="border-destructive/40">
                <CardContent className="p-3 space-y-1 text-xs">
                  {draftSummary.warnings.map((w, i) => (
                    <div key={i} className="flex items-center gap-1.5 text-destructive">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> {w.message}
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}

            {/* Scene toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-semibold">Danh sách cảnh ({scenes.length})</span>
                <Badge variant="outline">
                  {liveWordCount} từ · ~{liveDuration}s
                </Badge>
              </div>
              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => handleAddScene()}>
                <Plus className="h-3.5 w-3.5" /> Thêm cảnh
              </Button>
            </div>

            {scenes.map((sc, idx) => {
              const isSelected = idx === activeSceneIdx;
              const labelLen = (sc.label || "").length;
              const estSec = estimateSceneSeconds(sc, speed);
              return (
                <Card
                  key={sc.id}
                  onClick={() => setActiveSceneIdx(idx)}
                  className={`transition cursor-pointer ${
                    isSelected ? "ring-2 ring-primary border-primary/60" : "hover:border-muted-foreground/40"
                  }`}
                >
                  <CardContent className="p-3 space-y-2.5 text-xs">
                    {/* Row 1: index, beat, label, est duration, structure actions */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <Badge variant={isSelected ? "default" : "outline"}>Cảnh {idx + 1}</Badge>
                        <NativeSelect
                          value={sc.beat}
                          onChange={(e) => {
                            const nextBeat = e.target.value as AffiliateSceneDraft["beat"];
                            updateScenes(
                              scenes.map((x) => (x.id === sc.id ? { ...x, beat: nextBeat } : x)),
                              idx
                            );
                          }}
                          className="h-7 text-[11px] w-[86px]"
                        >
                          <option value="hook">hook</option>
                          <option value="context">context</option>
                          <option value="fact">fact</option>
                          <option value="con">con</option>
                          <option value="cta">cta</option>
                        </NativeSelect>
                        <span className="text-[11px] text-muted-foreground">~{estSec}s</span>
                      </div>

                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 w-7 p-0"
                          disabled={idx === 0}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleMove(idx, -1);
                          }}
                          title="Đưa lên trên"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 w-7 p-0"
                          disabled={idx === scenes.length - 1}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleMove(idx, 1);
                          }}
                          title="Đưa xuống dưới"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 w-7 p-0"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDuplicate(idx);
                          }}
                          title="Nhân đôi cảnh"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 w-7 p-0 text-destructive hover:text-destructive"
                          disabled={scenes.length <= 1}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDelete(idx);
                          }}
                          title="Xóa cảnh"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>

                    {/* Row 2: Pill Badge Label */}
                    <div className="flex items-center gap-2">
                      <label className="text-[11px] text-muted-foreground shrink-0">Nhãn pill trên:</label>
                      <Input
                        value={sc.label}
                        onChange={(e) =>
                          updateScenes(scenes.map((x) => (x.id === sc.id ? { ...x, label: e.target.value } : x)))
                        }
                        placeholder="Vd: Cảnh báo trước khi mua"
                        className="h-7 text-xs flex-1"
                      />
                      <span
                        className={`text-[10px] shrink-0 tabular-nums ${
                          labelLen > 28 ? "text-amber-600 font-semibold" : "text-muted-foreground"
                        }`}
                      >
                        {labelLen}/28
                      </span>
                    </div>

                    {/* Row 3: Subtitle + TTS */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      <div>
                        <div className="flex items-center justify-between">
                          <label className="text-[11px] text-muted-foreground">Phụ đề hiển thị (≤2 dòng)</label>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              updateScenes(
                                scenes.map((x) => (x.id === sc.id ? { ...x, tts_text: sc.display_text } : x))
                              );
                            }}
                            className="text-[10px] text-primary hover:underline"
                          >
                            Đồng bộ → TTS
                          </button>
                        </div>
                        <Textarea
                          rows={2}
                          value={sc.display_text}
                          onChange={(e) =>
                            updateScenes(
                              scenes.map((x) => (x.id === sc.id ? { ...x, display_text: e.target.value } : x))
                            )
                          }
                          className="mt-1 text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] text-muted-foreground">Giọng đọc TTS</label>
                        <Textarea
                          rows={2}
                          value={sc.tts_text}
                          onChange={(e) =>
                            updateScenes(scenes.map((x) => (x.id === sc.id ? { ...x, tts_text: e.target.value } : x)))
                          }
                          className="mt-1 text-xs"
                        />
                      </div>
                    </div>

                    {/* Row 4: Image + Transition SFX */}
                    <div className="flex flex-wrap items-center gap-3 pt-0.5">
                      {reviewImages.length > 0 && (
                        <div className="flex items-center gap-1.5 min-w-[200px] flex-1">
                          <label className="text-[11px] text-muted-foreground shrink-0">Ảnh:</label>
                          <NativeSelect
                            value={sc.image_rel_path || ""}
                            onChange={(e) => {
                              const val = e.target.value || null;
                              updateScenes(
                                scenes.map((x) => (x.id === sc.id ? { ...x, image_rel_path: val } : x))
                              );
                            }}
                            className="h-7 text-[11px] flex-1"
                          >
                            <option value="">Tự xoay vòng ảnh</option>
                            {reviewImages.map((img) => {
                              const rel = img.file_rel_path || `review_images/${img.video_id}.jpg`;
                              return (
                                <option key={img.video_id} value={rel}>
                                  {img.creator_handle || img.video_id}{" "}
                                  {img.status === "approved" ? "(đã duyệt)" : "(chờ duyệt)"}
                                </option>
                              );
                            })}
                          </NativeSelect>
                          {sc.image_rel_path && (() => {
                            const matched = reviewImages.find((img) => img.file_rel_path === sc.image_rel_path);
                            return matched ? (
                              <img
                                src={matched.file_url}
                                alt=""
                                className="h-7 w-7 rounded object-cover border shrink-0"
                              />
                            ) : null;
                          })()}
                        </div>
                      )}

                      <div className="flex items-center gap-1.5 min-w-[165px]">
                        <label className="text-[11px] text-muted-foreground shrink-0">SFX chuyển cảnh:</label>
                        <NativeSelect
                          value={sc.sfx_id || ""}
                          onChange={(e) => {
                            const val = e.target.value || null;
                            updateScenes(scenes.map((x) => (x.id === sc.id ? { ...x, sfx_id: val } : x)));
                          }}
                          className="h-7 text-[11px]"
                        >
                          <option value="">Không dùng</option>
                          {transitionSfx.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.file_path}
                            </option>
                          ))}
                        </NativeSelect>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })}

            {/* CTA Banner Editor */}
            <Card>
              <CardContent className="p-3 space-y-1.5 text-xs">
                <label className="font-medium">Banner CTA cảnh cuối (hiện ở góc trái trên nút Giỏ hàng)</label>
                <Input
                  value={draft.cta_text}
                  onChange={(e) => onUpdateDraft({ ...draft, cta_text: e.target.value })}
                  placeholder="👇 Nhấn giỏ hàng góc trái — Nay còn 105k"
                  className="h-8 text-xs"
                />
              </CardContent>
            </Card>

            {(draft.caption || (draft.hashtags && draft.hashtags.length > 0)) && (
              <CaptionHashtagsBox
                caption={draft.caption}
                hashtags={draft.hashtags}
                editable
                onChange={(caption, hashtags) => onUpdateDraft({ ...draft, caption, hashtags })}
              />
            )}
          </div>

          {/* RIGHT: Live 9:16 Preview + Audio/Export Controls */}
          <div className="xl:col-span-5 space-y-3 xl:sticky xl:top-4">
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-1 gap-3">
              {/* Instant 9:16 Phone Preview */}
              <Card>
                <CardContent className="p-3">
                  <div className="max-w-[270px] mx-auto">
                    <AffiliatePhonePreview
                      scenes={scenes}
                      activeSceneIndex={activeSceneIdx}
                      onSelectScene={setActiveSceneIdx}
                      ctaText={draft.cta_text}
                      priceToday={priceToday}
                      reviewImages={reviewImages}
                      preset={preset}
                      previewUrl={previewUrl}
                      productName={draft.product_name}
                    />
                  </div>
                </CardContent>
              </Card>

              {/* Global Audio, Speed & Export */}
              <Card>
                <CardHeader className="py-2.5 px-4">
                  <CardTitle className="text-sm flex items-center justify-between">
                    <span>Âm thanh & Xuất video</span>
                    <span className="text-[11px] font-normal text-muted-foreground">
                      {liveWordCount} từ (~{liveDuration}s)
                    </span>
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-xs px-4 pb-4">
                  <div className="flex items-center justify-between gap-2">
                    <span>Nền sản phẩm 9:16:</span>
                    {approvedCount > 0 ? (
                      <Badge variant="success">{approvedCount} video B-roll</Badge>
                    ) : reviewImages.length > 0 ? (
                      <Badge variant="secondary">{reviewImages.length} ảnh (Ken Burns)</Badge>
                    ) : (
                      <Badge variant="destructive">Thiếu ảnh/video</Badge>
                    )}
                  </div>

                  {/* BGM Picker + Constant Volume */}
                  <div className="rounded-md border p-2.5 space-y-2 bg-muted/20">
                    <div className="flex items-center justify-between">
                      <label className="font-medium flex items-center gap-1.5">
                        <Music className="h-3.5 w-3.5" /> Nhạc nền (BGM)
                      </label>
                      <Badge variant={autoDucking ? "outline" : "success"} className="text-[10px]">
                        {autoDucking ? "Tự giảm khi nói" : "Chạy đều"}
                      </Badge>
                    </div>
                    <NativeSelect
                      value={draft.bgm_path || ""}
                      onChange={(e) => onUpdateDraft({ ...draft, bgm_path: e.target.value || null })}
                      className="h-8 text-xs"
                    >
                      <option value="">Không dùng nhạc nền</option>
                      {music.map((m) => (
                        <option key={m.path} value={m.path}>
                          {m.path}
                        </option>
                      ))}
                    </NativeSelect>
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                        <span>Âm lượng nhạc nền</span>
                        <span className="tabular-nums font-medium text-foreground">
                          {Math.round(bgmVolume * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={35}
                        step={1}
                        value={Math.round(bgmVolume * 100)}
                        onChange={(e) =>
                          onUpdateDraft({ ...draft, bgm_volume: Number(e.target.value) / 100 })
                        }
                        className="w-full accent-primary cursor-pointer"
                      />
                    </div>
                    <label className="flex items-center gap-2 text-[11px] text-muted-foreground cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={autoDucking}
                        onChange={(e) => onUpdateDraft({ ...draft, auto_ducking: e.target.checked })}
                        className="rounded border"
                      />
                      Tự giảm nhạc khi có giọng nói (tắt = nhạc đều)
                    </label>
                  </div>

                  {/* Voice Speed */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-muted-foreground">Tốc độ giọng đọc</span>
                      <span className="font-medium tabular-nums">{speed.toFixed(2)}x</span>
                    </div>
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
                  </div>

                  {/* Layout Preset */}
                  <div>
                    <label className="text-muted-foreground">Bố cục hiển thị</label>
                    <NativeSelect
                      value={preset}
                      onChange={(e) => onPresetChange(e.target.value as LayoutPreset)}
                      className="mt-1 h-8 text-xs"
                    >
                      <option value="visual_subtitle">Visual-First bán hàng (khuyên dùng)</option>
                      <option value="top_compact">Thẻ gọn trên (top_compact)</option>
                      <option value="center">Thẻ giữa (center)</option>
                      <option value="bottom_compact">Thẻ gọn dưới (bottom_compact)</option>
                    </NativeSelect>
                  </div>

                  {/* Voice Selector */}
                  <div>
                    <label className="text-muted-foreground">Giọng đọc cho video này</label>
                    <NativeSelect
                      value={voice}
                      onChange={(e) => onVoiceChange(e.target.value)}
                      className="mt-1 h-8 text-xs"
                    >
                      <option value="">Mặc định ({defaultVoice || "tự động"})</option>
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
                    </NativeSelect>
                    <div className="mt-1 text-[10px] text-muted-foreground">
                      Gợi ý: giọng <strong>Nữ</strong> cho thời trang/mỹ phẩm, <strong>Nam</strong> cho công nghệ/gia dụng.
                    </div>
                  </div>

                  {!canRender && (
                    <div className="rounded border border-destructive/40 bg-destructive/5 p-2 text-[11px] text-destructive">
                      Cần điền Giá hôm nay và có ít nhất 1 video B-roll hoặc 1 ảnh sản phẩm/review ở Bước 2.
                    </div>
                  )}

                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      className="flex-1"
                      disabled={!canRender || previewing}
                      onClick={onPreview}
                    >
                      {previewing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="h-3.5 w-3.5" />}
                      Xem trước MP4
                    </Button>
                    <Button
                      size="sm"
                      className="flex-1"
                      disabled={!canRender || rendering}
                      onClick={onRender}
                    >
                      {rendering ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Film className="h-3.5 w-3.5" />}
                      Xuất MP4
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
