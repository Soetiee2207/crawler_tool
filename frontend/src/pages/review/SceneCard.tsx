import {
  ArrowDown,
  ArrowUp,
  Copy,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Play,
  Scissors,
  Trash2,
} from "lucide-react";
import { AssetCombobox, type PickerOption } from "@/components/shared/AssetCombobox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { materialFileUrl } from "@/lib/api";
import { estimateLines } from "@/lib/utils";
import type { AssetCatalog, PacingItem, Project, Segment, VoiceInfo } from "@/types";

interface SceneCardProps {
  seg: Segment;
  idx: number;
  totalScenes: number;
  project: Project;
  catalog: AssetCatalog | null;
  voices: VoiceInfo[];
  pacing?: PacingItem;
  isPlaying: boolean;
  memeOptions: PickerOption[];
  sfxOptions: PickerOption[];
  hasSavedHiddenImage: boolean;
  onUpdateProject: (next: Project) => void;
  onPreviewVoice: (seg: Segment) => void;
  onPreviewCard: (seg: Segment) => void;
  onPreviewSfx: (url: string) => void;
  onSyncTts: (seg: Segment) => void;
  onSplitScene: (seg: Segment) => void;
  onDuplicate: (idx: number) => void;
  onToggleOriginalImage: (seg: Segment) => void;
}

export function SceneCard({
  seg,
  idx,
  totalScenes,
  project,
  catalog,
  voices,
  pacing,
  isPlaying,
  memeOptions,
  sfxOptions,
  hasSavedHiddenImage,
  onUpdateProject,
  onPreviewVoice,
  onPreviewCard,
  onPreviewSfx,
  onSyncTts,
  onSplitScene,
  onDuplicate,
  onToggleOriginalImage,
}: SceneCardProps) {
  const estLines = pacing?.lines ?? estimateLines(seg.display_text, seg.kind === "reply");
  const tooManyLines = estLines > 5;
  const tooLongAudio = pacing?.too_long ?? false;
  const textMismatch = pacing?.text_mismatch ?? false;

  const memeItem = project.memes.find((m) => m.anchor.seg === seg.id) || null;
  const sfxItem = project.sfx.find((x) => x.anchor.seg === seg.id) || null;

  return (
    <Card className={`overflow-hidden transition-colors ${isPlaying ? "ring-2 ring-primary border-primary" : ""}`}>
      <CardContent className="p-3.5 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-muted text-xs font-semibold">
            {idx + 1}
          </span>
          <Badge variant={seg.kind === "post" ? "default" : "secondary"}>
            {seg.kind === "post" ? "Bài gốc" : "Comment"}
          </Badge>
          <span className="text-xs font-medium">@{seg.username}</span>

          {(seg.image_path || hasSavedHiddenImage) && (
            <button
              type="button"
              onClick={() => onToggleOriginalImage(seg)}
              className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] hover:bg-accent cursor-pointer"
              title={seg.image_path ? "Bấm để ẩn ảnh gốc khỏi thẻ" : "Bấm để hiện lại ảnh gốc"}
            >
              {seg.image_path ? <ImageIcon className="h-3 w-3 text-emerald-600" /> : <EyeOff className="h-3 w-3 text-muted-foreground" />}
              <span>{seg.image_path ? "Có ảnh gốc" : "Đang ẩn ảnh"}</span>
            </button>
          )}
          {tooManyLines && <Badge variant="warning">{estLines} dòng (&gt;5)</Badge>}
          {textMismatch && (
            <Badge variant="warning">Lệch chữ {Math.round((pacing?.text_diff_ratio || 0) * 100)}%</Badge>
          )}
          {pacing && <Badge variant={tooLongAudio ? "warning" : "outline"}>{pacing.effective_duration}s</Badge>}

          <div className="ml-auto flex items-center gap-1">
            {textMismatch && (
              <Button size="xs" variant="outline" onClick={() => onSyncTts(seg)}>
                Đồng bộ TTS
              </Button>
            )}
            <NativeSelect
              value={seg.voice || project.voice}
              onChange={(e) => {
                const next = [...project.segments];
                next[idx] = { ...seg, voice: e.target.value };
                onUpdateProject({ ...project, segments: next });
              }}
              className="h-7 w-40 text-xs"
            >
              {voices.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.id} ({v.gender === "female" ? "Nữ" : "Nam"})
                </option>
              ))}
            </NativeSelect>

            {(tooManyLines || tooLongAudio) && (
              <Button size="xs" variant="outline" onClick={() => onSplitScene(seg)}>
                <Scissors className="h-3 w-3" /> Tách đôi
              </Button>
            )}

            <Button size="icon" variant="ghost" className="h-7 w-7" title="Xem trước thẻ PNG" onClick={() => onPreviewCard(seg)}>
              <Eye className="h-3.5 w-3.5" />
            </Button>
            <Button size="icon" variant="ghost" className="h-7 w-7" title="Nhân bản cảnh" onClick={() => onDuplicate(idx)}>
              <Copy className="h-3.5 w-3.5" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className="h-7 w-7"
              disabled={idx === 0}
              onClick={() => {
                const next = [...project.segments];
                [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                onUpdateProject({ ...project, segments: next });
              }}
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className="h-7 w-7"
              disabled={idx === totalScenes - 1}
              onClick={() => {
                const next = [...project.segments];
                [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
                onUpdateProject({ ...project, segments: next });
              }}
            >
              <ArrowDown className="h-3.5 w-3.5" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className="h-7 w-7 text-destructive"
              onClick={() => {
                const nextSegs = project.segments.filter((s) => s.id !== seg.id);
                onUpdateProject({
                  ...project,
                  segments: nextSegs,
                  memes: project.memes.filter((m) => m.anchor.seg !== seg.id),
                  sfx: project.sfx.filter((x) => x.anchor.seg !== seg.id),
                });
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span className="font-medium text-foreground">Hiển thị trên thẻ</span>
              <span>{estLines}/5 dòng</span>
            </div>
            <Textarea
              rows={3}
              value={seg.display_text}
              onChange={(e) => {
                const next = [...project.segments];
                next[idx] = { ...seg, display_text: e.target.value };
                onUpdateProject({ ...project, segments: next });
              }}
              className="text-xs resize-none"
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span className="font-medium text-foreground">Giọng đọc TTS</span>
              <button
                type="button"
                onClick={() => onPreviewVoice(seg)}
                className="inline-flex items-center gap-1 text-primary hover:underline cursor-pointer"
              >
                <Play className="h-3 w-3" />
                {isPlaying ? "Đang phát" : "Nghe thử"}
              </button>
            </div>
            <Textarea
              rows={3}
              value={seg.read_text}
              onChange={(e) => {
                const next = [...project.segments];
                next[idx] = { ...seg, read_text: e.target.value };
                onUpdateProject({ ...project, segments: next });
              }}
              className="text-xs resize-none"
            />
          </div>
        </div>

        <div className="grid gap-2 sm:grid-cols-12 items-center pt-1 border-t">
          <div className="sm:col-span-5 flex items-center gap-1.5">
            <span className="text-[11px] font-medium text-muted-foreground w-10 shrink-0">Meme</span>
            <AssetCombobox
              className="flex-1 min-w-0"
              value={memeItem?.path || null}
              options={memeOptions}
              placeholder="Chọn meme..."
              onChange={(path) => {
                const others = project.memes.filter((m) => m.anchor.seg !== seg.id);
                if (!path) {
                  onUpdateProject({ ...project, memes: others });
                } else {
                  const nextMeme = memeItem
                    ? { ...memeItem, path }
                    : {
                        id: `m_${Math.random().toString(16).slice(2, 8)}`,
                        path,
                        anchor: { seg: seg.id, offset: 0, edge: "end" as const },
                        trigger: "after_tts" as const,
                        duration: 3.0,
                        position: "bottom-center" as const,
                        size: 0.62,
                        volume: 0.85,
                      };
                  onUpdateProject({ ...project, memes: [...others, nextMeme] });
                }
              }}
            />
            {memeItem && (
              <NativeSelect
                value={memeItem.trigger || ((memeItem.anchor.edge || "end") === "end" ? "after_tts" : "start")}
                onChange={(e) => {
                  const trig = e.target.value as "after_tts" | "end" | "start";
                  onUpdateProject({
                    ...project,
                    memes: project.memes.map((m) =>
                      m.id === memeItem.id
                        ? { ...m, trigger: trig, anchor: { ...m.anchor, edge: trig === "start" ? "start" : "end" } }
                        : m
                    ),
                  });
                }}
                className="h-8 w-24 text-[11px] shrink-0"
              >
                <option value="after_tts">Sau thoại</option>
                <option value="end">35% cuối</option>
                <option value="start">Đầu thẻ</option>
              </NativeSelect>
            )}
          </div>

          <div className="sm:col-span-2 flex items-center gap-1">
            <Input
              type="number"
              min={2}
              max={4}
              step={0.5}
              disabled={!memeItem}
              value={memeItem?.duration ?? 3}
              onChange={(e) => {
                if (!memeItem) return;
                const val = Math.min(4, Math.max(2, Number(e.target.value) || 3));
                onUpdateProject({
                  ...project,
                  memes: project.memes.map((m) => (m.id === memeItem.id ? { ...m, duration: val } : m)),
                });
              }}
              className="h-8 text-xs w-16"
            />
            <span className="text-[11px] text-muted-foreground">giây</span>
          </div>

          <div className="sm:col-span-5 flex items-center gap-1.5">
            <span className="text-[11px] font-medium text-muted-foreground w-8 shrink-0">SFX</span>
            <AssetCombobox
              className="flex-1 min-w-0"
              value={sfxItem?.path || null}
              options={sfxOptions}
              placeholder="Chọn SFX..."
              onPreview={(path) => onPreviewSfx(materialFileUrl("sfx", path))}
              onChange={(path) => {
                const others = project.sfx.filter((x) => x.anchor.seg !== seg.id);
                if (!path) {
                  onUpdateProject({ ...project, sfx: others });
                } else {
                  const catSfx = catalog?.sfx.find((c) => c.file_path === path);
                  const sfxCat = catSfx?.category || "reaction";
                  const nextSfx = sfxItem
                    ? { ...sfxItem, path, category: sfxCat }
                    : {
                        id: `s_${Math.random().toString(16).slice(2, 8)}`,
                        path,
                        anchor: {
                          seg: seg.id,
                          offset: 0,
                          edge: (sfxCat === "transition" ? "start" : "end") as "start" | "end",
                        },
                        category: sfxCat,
                        duration: sfxCat === "transition" ? 0.3 : null,
                        volume: sfxCat === "transition" ? 0.35 : 0.85,
                      };
                  onUpdateProject({ ...project, sfx: [...others, nextSfx] });
                }
              }}
            />
            {sfxItem && (
              <Button
                size="xs"
                variant="outline"
                className="h-8 px-2 text-[11px] shrink-0"
                title="Bấm để đổi thời điểm phát SFX"
                onClick={() => {
                  const nextEdge: "start" | "end" = (sfxItem.anchor.edge || "end") === "end" ? "start" : "end";
                  onUpdateProject({
                    ...project,
                    sfx: project.sfx.map((x) =>
                      x.id === sfxItem.id ? { ...x, anchor: { ...x.anchor, edge: nextEdge } } : x
                    ),
                  });
                }}
              >
                {(sfxItem.anchor.edge || "start") === "end" ? "Sau đọc" : "Đầu thẻ"}
              </Button>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
