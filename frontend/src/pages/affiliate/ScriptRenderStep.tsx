import { AlertTriangle, Eye, Film, Loader2, Save, ShieldAlert, Sparkles } from "lucide-react";
import { CaptionHashtagsBox } from "@/components/shared/CaptionHashtagsBox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { AffiliateDraftSummary, AffiliateVaultItem, VoiceInfo } from "@/types";

interface ScriptRenderStepProps {
  draftSummary: AffiliateDraftSummary | null;
  reviewImages: AffiliateVaultItem[];
  extraNote: string;
  onExtraNoteChange: (v: string) => void;
  directing: boolean;
  savingDraft: boolean;
  preset: "top_compact" | "center" | "bottom_compact";
  onPresetChange: (p: "top_compact" | "center" | "bottom_compact") => void;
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

export function ScriptRenderStep({
  draftSummary,
  reviewImages,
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
  const canRender = approvedCount > 0 && priceToday.trim().length > 0 && !!draftSummary;

  return (
    <div className="space-y-3">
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
        </CardContent>
      </Card>

      {draftSummary && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          <div className="xl:col-span-8 space-y-3">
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

            {draftSummary.draft.scenes.map((sc, idx) => (
              <Card key={sc.id}>
                <CardContent className="p-3 space-y-2 text-xs">
                  <div className="flex items-center gap-2">
                    <Badge variant="outline">Cảnh {idx + 1}</Badge>
                    <Badge variant="secondary">{sc.beat}</Badge>
                    <span className="font-medium">{sc.label}</span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    <div>
                      <label className="text-[11px] text-muted-foreground">Hiển thị trên thẻ</label>
                      <Textarea
                        rows={3}
                        value={sc.display_text}
                        onChange={(e) => {
                          const scenes = draftSummary.draft.scenes.map((x) =>
                            x.id === sc.id ? { ...x, display_text: e.target.value } : x
                          );
                          onUpdateDraft({ ...draftSummary.draft, scenes });
                        }}
                        className="mt-1 text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-muted-foreground">Giọng đọc TTS</label>
                      <Textarea
                        rows={3}
                        value={sc.tts_text}
                        onChange={(e) => {
                          const scenes = draftSummary.draft.scenes.map((x) =>
                            x.id === sc.id ? { ...x, tts_text: e.target.value } : x
                          );
                          onUpdateDraft({ ...draftSummary.draft, scenes });
                        }}
                        className="mt-1 text-xs"
                      />
                    </div>
                  </div>
                  {reviewImages.length > 0 && (
                    <div className="flex items-center gap-2 pt-1">
                      <label className="text-[11px] text-muted-foreground shrink-0">Ảnh đính kèm trên thẻ:</label>
                      <NativeSelect
                        value={sc.image_rel_path || ""}
                        onChange={(e) => {
                          const val = e.target.value || null;
                          const scenes = draftSummary.draft.scenes.map((x) =>
                            x.id === sc.id ? { ...x, image_rel_path: val } : x
                          );
                          onUpdateDraft({ ...draftSummary.draft, scenes });
                        }}
                        className="h-7 text-[11px] max-w-xs"
                      >
                        <option value="">Không đính kèm</option>
                        {reviewImages.map((img) => {
                          const rel = img.file_rel_path || `review_images/${img.video_id}.jpg`;
                          return (
                            <option key={img.video_id} value={rel}>
                              {img.creator_handle || img.video_id} {img.status === "approved" ? "(đã duyệt)" : "(chờ duyệt)"}
                            </option>
                          );
                        })}
                      </NativeSelect>
                      {sc.image_rel_path && (() => {
                        const matched = reviewImages.find((img) => img.file_rel_path === sc.image_rel_path);
                        return matched ? (
                          <img src={matched.file_url} alt="" className="h-8 w-8 rounded object-cover border shrink-0" />
                        ) : null;
                      })()}
                    </div>
                  )}
                </CardContent>
              </Card>
            ))}

            <Card>
              <CardContent className="p-3 flex flex-wrap items-center gap-2 text-xs">
                <Input
                  value={draftSummary.draft.cta_text}
                  onChange={(e) => onUpdateDraft({ ...draftSummary.draft, cta_text: e.target.value })}
                  placeholder="Banner CTA cuối video..."
                  className="h-8 flex-1 text-xs"
                />
                <Button size="sm" variant="outline" onClick={() => onSaveDraft(draftSummary.draft)} disabled={savingDraft}>
                  <Save className="h-3.5 w-3.5" /> Lưu chỉnh sửa
                </Button>
              </CardContent>
            </Card>

            {(draftSummary.draft.caption || (draftSummary.draft.hashtags && draftSummary.draft.hashtags.length > 0)) && (
              <CaptionHashtagsBox
                caption={draftSummary.draft.caption}
                hashtags={draftSummary.draft.hashtags}
                editable
                onChange={(caption, hashtags) =>
                  onUpdateDraft({ ...draftSummary.draft, caption, hashtags })
                }
              />
            )}
          </div>

          <div className="xl:col-span-4 space-y-3">
            <Card>
              <CardHeader className="py-3 px-4">
                <CardTitle className="text-sm">Pre-Export & Xuất video</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span>Số từ / Thời lượng:</span>
                  <strong>{draftSummary.stats.word_count} từ (~{draftSummary.stats.estimated_duration}s)</strong>
                </div>
                <div className="flex items-center justify-between">
                  <span>B-roll đã duyệt:</span>
                  <Badge variant={approvedCount > 0 ? "success" : "destructive"}>{approvedCount} clip</Badge>
                </div>
                <div className="flex items-center justify-between">
                  <span>Giá hôm nay:</span>
                  <Badge variant={priceToday.trim() ? "secondary" : "destructive"}>
                    {priceToday.trim() || "Chưa xác nhận"}
                  </Badge>
                </div>
                <div>
                  <label className="text-muted-foreground">Vị trí thẻ trên B-roll</label>
                  <NativeSelect
                    value={preset}
                    onChange={(e) => onPresetChange(e.target.value as "top_compact" | "center" | "bottom_compact")}
                    className="mt-1 h-8 text-xs"
                  >
                    <option value="top_compact">Trên gọn (top_compact)</option>
                    <option value="center">Giữa (center)</option>
                    <option value="bottom_compact">Dưới gọn (bottom_compact)</option>
                  </NativeSelect>
                </div>

                <div>
                  <label className="text-muted-foreground">Giọng đọc cho video này</label>
                  <NativeSelect
                    value={voice}
                    onChange={(e) => onVoiceChange(e.target.value)}
                    className="mt-1 h-8 text-xs"
                  >
                    <option value="">Mặc định ({defaultVoice || "tự động"})</option>
                    {voices.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </NativeSelect>
                </div>

                {!canRender && (
                  <div className="rounded border border-destructive/40 bg-destructive/5 p-2 text-[11px] text-destructive">
                    Cần ít nhất 1 B-roll đã duyệt và đã điền Giá hôm nay.
                  </div>
                )}

                <div className="flex gap-2">
                  <Button size="sm" variant="outline" className="flex-1" disabled={!canRender || previewing} onClick={onPreview}>
                    {previewing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="h-3.5 w-3.5" />}
                    Xem trước
                  </Button>
                  <Button size="sm" className="flex-1" disabled={!canRender || rendering} onClick={onRender}>
                    {rendering ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Film className="h-3.5 w-3.5" />}
                    Xuất MP4
                  </Button>
                </div>

                {previewUrl && (
                  <video src={previewUrl} controls className="w-full rounded border bg-black aspect-[9/16]" />
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
