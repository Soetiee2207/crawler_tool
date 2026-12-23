import { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Merge,
  Music,
  Palette,
  Play,
  Plus,
  Scissors,
  Settings2,
  Shuffle,
  Sliders,
  Trash2,
  Volume2,
} from "lucide-react";
import { CaptionHashtagsBox } from "@/components/shared/CaptionHashtagsBox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { materialFileUrl } from "@/lib/api";
import type { ComputedTimeline } from "@/lib/timeline";
import type {
  AffiliateSubtitleStyle,
  MaterialsBundle,
  MemeItem,
  MemeTrigger,
  OverlayItem,
  Position,
  Project,
  Segment,
  SfxItem,
  TextItem,
  VoiceInfo,
} from "@/types";
import { POSITIONS, type Selection } from "./types";

type InspectorTab = "selection" | "style" | "audio" | "project";

const SPEED_PRESETS = [0.95, 1.0, 1.06, 1.12, 1.2];
const DEFAULT_SUB_STYLE: AffiliateSubtitleStyle = {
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

interface InspectorPanelProps {
  project: Project;
  timeline: ComputedTimeline;
  materials: MaterialsBundle | null;
  voices: VoiceInfo[];
  sel: Selection;
  onSelect: (sel: Selection) => void;
  onUpdate: (next: Project) => void;
  onPlaySegmentTts: (segId: string) => void;
  onPlayAudioUrl: (url: string, volume?: number) => void;
  onSplitSegment: () => void;
  onMergeSegment: () => void;
  onMoveSegment: (dir: -1 | 1) => void;
  onDuplicateSegment: () => void;
}

export function InspectorPanel({
  project,
  timeline,
  materials,
  voices,
  sel,
  onSelect,
  onUpdate,
  onPlaySegmentTts,
  onPlayAudioUrl,
  onSplitSegment,
  onMergeSegment,
  onMoveSegment,
  onDuplicateSegment,
}: InspectorPanelProps) {
  const [tab, setTab] = useState<InspectorTab>("selection");

  // Auto-switch back to Selection tab whenever user clicks an item on Timeline
  useEffect(() => {
    if (sel) setTab("selection");
  }, [sel]);

  const selectedSeg: Segment | null =
    sel?.type === "seg" ? project.segments.find((s) => s.id === sel.id) || null : null;
  const selectedSegIdx = selectedSeg ? project.segments.findIndex((s) => s.id === selectedSeg.id) : -1;
  const selectedMeme: MemeItem | null =
    sel?.type === "meme" ? project.memes.find((m) => m.id === sel.id) || null : null;
  const selectedSfx: SfxItem | null =
    sel?.type === "sfx" ? project.sfx.find((x) => x.id === sel.id) || null : null;
  const selectedText: TextItem | null =
    sel?.type === "text" ? project.texts.find((x) => x.id === sel.id) || null : null;

  const femaleVoices = voices.filter((v) => /female|nữ|nu/i.test(v.gender || ""));
  const maleVoices = voices.filter((v) => /male|nam/i.test(v.gender || "") && !/female/i.test(v.gender || ""));
  const otherVoices = voices.filter((v) => !femaleVoices.includes(v) && !maleVoices.includes(v));

  const renderVoiceOptions = () => (
    <>
      {femaleVoices.length > 0 && (
        <optgroup label="Giọng Nữ">
          {femaleVoices.map((v) => (
            <option key={v.id} value={v.id}>
              [Nữ] {v.label}
            </option>
          ))}
        </optgroup>
      )}
      {maleVoices.length > 0 && (
        <optgroup label="Giọng Nam">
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

  const subStyle: AffiliateSubtitleStyle = { ...DEFAULT_SUB_STYLE, ...(project.subtitle_style || {}) };
  const updateSubStyle = (patch: Partial<AffiliateSubtitleStyle>) =>
    onUpdate({ ...project, subtitle_style: { ...subStyle, ...patch } });

  const overlays = project.overlays || [];
  const addOverlay = () => {
    const lastSeg = project.segments[project.segments.length - 1];
    const item: OverlayItem = {
      id: `ov_${Math.random().toString(16).slice(2, 8)}`,
      type: "badge",
      position: "bottom-left",
      start: 0,
      end: null,
      anchor_seg: lastSeg?.id || null,
      y_pct: 0.77,
      text: "Follow kênh để xem tiếp!",
      bg_color: "#F59E0BE8",
      text_color: "#111111",
    };
    onUpdate({ ...project, overlays: [...overlays, item] });
  };

  const bgm = project.music[0];

  return (
    <Card className="lg:col-span-7 overflow-hidden flex flex-col">
      {/* 4-Tab Header */}
      <div className="grid grid-cols-4 border-b bg-muted/30 text-[11px] font-medium">
        {(
          [
            { id: "selection", label: "Đang chọn", icon: Sliders },
            { id: "style", label: "Bố cục & Style", icon: Palette },
            { id: "audio", label: "Âm thanh", icon: Volume2 },
            { id: "project", label: "Dự án", icon: Settings2 },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`flex items-center justify-center gap-1 py-2.5 border-b-2 transition cursor-pointer ${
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
      <div className="p-3.5 space-y-3 text-xs max-h-[540px] overflow-y-auto">
        {/* TAB 1: SELECTION */}
        {tab === "selection" && (
          <>
            {!sel && (
              <div className="rounded-lg border border-dashed p-6 text-center text-muted-foreground space-y-1">
                <div className="font-medium text-foreground">Chưa chọn mục nào trên Timeline</div>
                <div className="text-[11px]">Click vào một Thẻ, Meme, SFX hoặc Chữ ở Timeline bên dưới để chỉnh chi tiết.</div>
              </div>
            )}

            {selectedSeg && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Badge>#{selectedSegIdx + 1}</Badge>
                    <span className="font-semibold">@{selectedSeg.username}</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button size="icon" variant="ghost" className="h-7 w-7" disabled={selectedSegIdx <= 0} onClick={() => onMoveSegment(-1)} title="Lên">
                      <ArrowUp className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7"
                      disabled={selectedSegIdx >= project.segments.length - 1}
                      onClick={() => onMoveSegment(1)}
                      title="Xuống"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </Button>
                    <Button size="xs" variant="outline" onClick={onSplitSegment} title="Tách đôi thẻ">
                      <Scissors className="h-3 w-3" /> Tách
                    </Button>
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={selectedSegIdx >= project.segments.length - 1}
                      onClick={onMergeSegment}
                      title="Gộp với thẻ sau"
                    >
                      <Merge className="h-3 w-3" /> Gộp
                    </Button>
                    <Button size="icon" variant="ghost" className="h-7 w-7" onClick={onDuplicateSegment} title="Nhân đôi">
                      <Copy className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7 text-destructive"
                      disabled={project.segments.length <= 1}
                      onClick={() => {
                        onUpdate({
                          ...project,
                          segments: project.segments.filter((s) => s.id !== selectedSeg.id),
                        });
                        onSelect(null);
                      }}
                      title="Xóa thẻ"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="font-medium">Nội dung hiển thị</label>
                    <button
                      type="button"
                      className="text-[10px] text-primary hover:underline"
                      onClick={() =>
                        onUpdate({
                          ...project,
                          segments: project.segments.map((s) =>
                            s.id === selectedSeg.id ? { ...s, read_text: selectedSeg.display_text } : s
                          ),
                        })
                      }
                    >
                      Đồng bộ → TTS
                    </button>
                  </div>
                  <Textarea
                    rows={3}
                    value={selectedSeg.display_text}
                    onChange={(e) =>
                      onUpdate({
                        ...project,
                        segments: project.segments.map((s) =>
                          s.id === selectedSeg.id ? { ...s, display_text: e.target.value } : s
                        ),
                      })
                    }
                    className="text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="font-medium">Giọng đọc TTS</label>
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() => onPlaySegmentTts(selectedSeg.id)}
                    >
                      <Play className="h-3 w-3" /> Nghe thử
                    </Button>
                  </div>
                  <Textarea
                    rows={2}
                    value={selectedSeg.read_text}
                    onChange={(e) =>
                      onUpdate({
                        ...project,
                        segments: project.segments.map((s) =>
                          s.id === selectedSeg.id ? { ...s, read_text: e.target.value } : s
                        ),
                      })
                    }
                    className="text-xs"
                  />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div className="col-span-2">
                    <label className="text-muted-foreground">Giọng riêng thẻ</label>
                    <NativeSelect
                      value={selectedSeg.voice || project.voice}
                      onChange={(e) =>
                        onUpdate({
                          ...project,
                          segments: project.segments.map((s) =>
                            s.id === selectedSeg.id ? { ...s, voice: e.target.value } : s
                          ),
                        })
                      }
                      className="h-8 text-xs mt-1"
                    >
                      {renderVoiceOptions()}
                    </NativeSelect>
                  </div>
                  <div>
                    <label className="text-muted-foreground">Giữ (s)</label>
                    <Input
                      type="number"
                      step={0.1}
                      min={0}
                      value={selectedSeg.hold}
                      onChange={(e) =>
                        onUpdate({
                          ...project,
                          segments: project.segments.map((s) =>
                            s.id === selectedSeg.id ? { ...s, hold: Number(e.target.value) || 0 } : s
                          ),
                        })
                      }
                      className="h-8 text-xs mt-1"
                    />
                  </div>
                  <div>
                    <label className="text-muted-foreground">Tỉ lệ</label>
                    <Input
                      type="number"
                      step={0.05}
                      min={0.5}
                      max={2}
                      value={selectedSeg.scale}
                      onChange={(e) =>
                        onUpdate({
                          ...project,
                          segments: project.segments.map((s) =>
                            s.id === selectedSeg.id ? { ...s, scale: Number(e.target.value) || 1 } : s
                          ),
                        })
                      }
                      className="h-8 text-xs mt-1"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="text-muted-foreground">Nhãn pill (badge)</label>
                    <Input
                      value={selectedSeg.badge || ""}
                      onChange={(e) =>
                        onUpdate({
                          ...project,
                          segments: project.segments.map((s) =>
                            s.id === selectedSeg.id ? { ...s, badge: e.target.value } : s
                          ),
                        })
                      }
                      placeholder="Tùy chọn..."
                      className="h-8 text-xs mt-1"
                    />
                  </div>
                  <div>
                    <label className="text-muted-foreground">Lệch X (dx)</label>
                    <Input
                      type="number"
                      value={selectedSeg.dx}
                      onChange={(e) =>
                        onUpdate({
                          ...project,
                          segments: project.segments.map((s) =>
                            s.id === selectedSeg.id ? { ...s, dx: Number(e.target.value) || 0 } : s
                          ),
                        })
                      }
                      className="h-8 text-xs mt-1"
                    />
                  </div>
                  <div>
                    <label className="text-muted-foreground">Lệch Y (dy)</label>
                    <Input
                      type="number"
                      value={selectedSeg.dy}
                      onChange={(e) =>
                        onUpdate({
                          ...project,
                          segments: project.segments.map((s) =>
                            s.id === selectedSeg.id ? { ...s, dy: Number(e.target.value) || 0 } : s
                          ),
                        })
                      }
                      className="h-8 text-xs mt-1"
                    />
                  </div>
                </div>
              </div>
            )}

            {selectedMeme && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-muted-foreground">File Meme</label>
                    <NativeSelect
                      value={selectedMeme.path}
                      onChange={(e) =>
                        onUpdate({
                          ...project,
                          memes: project.memes.map((m) =>
                            m.id === selectedMeme.id ? { ...m, path: e.target.value } : m
                          ),
                        })
                      }
                      className="h-8 text-xs mt-1"
                    >
                      {(materials?.memes || []).map((m) => (
                        <option key={m.path} value={m.path}>
                          {m.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div>
                    <label className="text-muted-foreground">Gắn với thẻ</label>
                    <NativeSelect
                      value={selectedMeme.anchor.seg || ""}
                      onChange={(e) =>
                        onUpdate({
                          ...project,
                          memes: project.memes.map((m) =>
                            m.id === selectedMeme.id
                              ? { ...m, anchor: { ...m.anchor, seg: e.target.value || null } }
                              : m
                          ),
                        })
                      }
                      className="h-8 text-xs mt-1"
                    >
                      {project.segments.map((s, i) => (
                        <option key={s.id} value={s.id}>
                          #{i + 1} @{s.username}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="text-muted-foreground">Thời điểm</label>
                    <NativeSelect
                      value={selectedMeme.trigger || "after_tts"}
                      onChange={(e) =>
                        onUpdate({
                          ...project,
                          memes: project.memes.map((m) =>
                            m.id === selectedMeme.id ? { ...m, trigger: e.target.value as MemeTrigger } : m
                          ),
                        })
                      }
                      className="h-8 text-xs mt-1"
                    >
                      <option value="after_tts">Sau khi đọc</option>
                      <option value="start">Đầu thẻ</option>
                      <option value="end">Cuối thẻ</option>
                    </NativeSelect>
                  </div>
                  <div>
                    <label className="text-muted-foreground">Vị trí</label>
                    <NativeSelect
                      value={selectedMeme.position}
                      onChange={(e) =>
                        onUpdate({
                          ...project,
                          memes: project.memes.map((m) =>
                            m.id === selectedMeme.id ? { ...m, position: e.target.value as Position } : m
                          ),
                        })
                      }
                      className="h-8 text-xs mt-1"
                    >
                      {POSITIONS.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div>
                    <label className="text-muted-foreground">Thời lượng (s)</label>
                    <Input
                      type="number"
                      step={0.1}
                      min={0.5}
                      max={10}
                      value={selectedMeme.duration ?? 3}
                      onChange={(e) =>
                        onUpdate({
                          ...project,
                          memes: project.memes.map((m) =>
                            m.id === selectedMeme.id ? { ...m, duration: Number(e.target.value) || 3 } : m
                          ),
                        })
                      }
                      className="h-8 text-xs mt-1"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-muted-foreground">Cỡ meme ({Math.round(selectedMeme.size * 100)}%)</label>
                    <input
                      type="range"
                      min={35}
                      max={85}
                      value={Math.round(selectedMeme.size * 100)}
                      onChange={(e) =>
                        onUpdate({
                          ...project,
                          memes: project.memes.map((m) =>
                            m.id === selectedMeme.id ? { ...m, size: Number(e.target.value) / 100 } : m
                          ),
                        })
                      }
                      className="w-full accent-primary mt-1"
                    />
                  </div>
                  <div>
                    <label className="text-muted-foreground">Âm lượng ({Math.round(selectedMeme.volume * 100)}%)</label>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round(selectedMeme.volume * 100)}
                      onChange={(e) =>
                        onUpdate({
                          ...project,
                          memes: project.memes.map((m) =>
                            m.id === selectedMeme.id ? { ...m, volume: Number(e.target.value) / 100 } : m
                          ),
                        })
                      }
                      className="w-full accent-primary mt-1"
                    />
                  </div>
                </div>
                <Button
                  size="xs"
                  variant="destructive"
                  onClick={() => {
                    onUpdate({ ...project, memes: project.memes.filter((m) => m.id !== selectedMeme.id) });
                    onSelect(null);
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Xóa meme
                </Button>
              </div>
            )}

            {selectedSfx && (
              <div className="space-y-3">
                <div className="flex items-end gap-2">
                  <div className="flex-1">
                    <label className="text-muted-foreground">File SFX</label>
                    <NativeSelect
                      value={selectedSfx.path}
                      onChange={(e) =>
                        onUpdate({
                          ...project,
                          sfx: project.sfx.map((x) =>
                            x.id === selectedSfx.id ? { ...x, path: e.target.value } : x
                          ),
                        })
                      }
                      className="h-8 text-xs mt-1"
                    >
                      {(materials?.sfx || []).map((s) => (
                        <option key={s.path} value={s.path}>
                          {s.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8"
                    onClick={() => onPlayAudioUrl(materialFileUrl("sfx", selectedSfx.path), selectedSfx.volume)}
                  >
                    <Play className="h-3.5 w-3.5" /> Nghe thử
                  </Button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-muted-foreground">Gắn với thẻ</label>
                    <NativeSelect
                      value={selectedSfx.anchor.seg || ""}
                      onChange={(e) =>
                        onUpdate({
                          ...project,
                          sfx: project.sfx.map((x) =>
                            x.id === selectedSfx.id
                              ? { ...x, anchor: { ...x.anchor, seg: e.target.value || null } }
                              : x
                          ),
                        })
                      }
                      className="h-8 text-xs mt-1"
                    >
                      {project.segments.map((s, i) => (
                        <option key={s.id} value={s.id}>
                          #{i + 1} @{s.username}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div>
                    <label className="text-muted-foreground">Âm lượng ({Math.round(selectedSfx.volume * 100)}%)</label>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round(selectedSfx.volume * 100)}
                      onChange={(e) =>
                        onUpdate({
                          ...project,
                          sfx: project.sfx.map((x) =>
                            x.id === selectedSfx.id ? { ...x, volume: Number(e.target.value) / 100 } : x
                          ),
                        })
                      }
                      className="w-full accent-primary mt-2"
                    />
                  </div>
                </div>
                <Button
                  size="xs"
                  variant="destructive"
                  onClick={() => {
                    onUpdate({ ...project, sfx: project.sfx.filter((x) => x.id !== selectedSfx.id) });
                    onSelect(null);
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Xóa SFX
                </Button>
              </div>
            )}

            {selectedText && (
              <div className="space-y-3">
                <div>
                  <label className="text-muted-foreground">Nội dung chữ</label>
                  <Input
                    value={selectedText.text}
                    onChange={(e) =>
                      onUpdate({
                        ...project,
                        texts: project.texts.map((x) =>
                          x.id === selectedText.id ? { ...x, text: e.target.value } : x
                        ),
                      })
                    }
                    className="h-8 text-xs mt-1"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-muted-foreground">Vị trí</label>
                    <NativeSelect
                      value={selectedText.position}
                      onChange={(e) =>
                        onUpdate({
                          ...project,
                          texts: project.texts.map((x) =>
                            x.id === selectedText.id
                              ? { ...x, position: e.target.value as "top" | "middle" | "bottom" }
                              : x
                          ),
                        })
                      }
                      className="h-8 text-xs mt-1"
                    >
                      <option value="top">Trên</option>
                      <option value="middle">Giữa</option>
                      <option value="bottom">Dưới</option>
                    </NativeSelect>
                  </div>
                  <div>
                    <label className="text-muted-foreground">Thời lượng (s)</label>
                    <Input
                      type="number"
                      step={0.5}
                      min={0.5}
                      value={selectedText.duration ?? 3}
                      onChange={(e) =>
                        onUpdate({
                          ...project,
                          texts: project.texts.map((x) =>
                            x.id === selectedText.id ? { ...x, duration: Number(e.target.value) || 3 } : x
                          ),
                        })
                      }
                      className="h-8 text-xs mt-1"
                    />
                  </div>
                </div>
                <Button
                  size="xs"
                  variant="destructive"
                  onClick={() => {
                    onUpdate({ ...project, texts: project.texts.filter((x) => x.id !== selectedText.id) });
                    onSelect(null);
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Xóa chữ
                </Button>
              </div>
            )}
          </>
        )}

        {/* TAB 2: LAYOUT & STYLE */}
        {tab === "style" && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-muted-foreground">Bố cục hiển thị</label>
                <NativeSelect
                  value={project.card_layout_preset || "center"}
                  onChange={(e) =>
                    onUpdate({
                      ...project,
                      card_layout_preset: e.target.value as Project["card_layout_preset"],
                    })
                  }
                  className="h-8 text-xs mt-1"
                >
                  <option value="center">Thẻ Threads giữa (center)</option>
                  <option value="top_compact">Thẻ gọn trên (top_compact)</option>
                  <option value="bottom_compact">Thẻ gọn dưới (bottom_compact)</option>
                  <option value="visual_subtitle">Phụ đề sạch (visual_subtitle)</option>
                </NativeSelect>
              </div>
              <div>
                <label className="text-muted-foreground">Theme thẻ</label>
                <NativeSelect
                  value={project.theme}
                  onChange={(e) => onUpdate({ ...project, theme: e.target.value as "light" | "dark" })}
                  className="h-8 text-xs mt-1"
                >
                  <option value="light">Nền trắng (Light)</option>
                  <option value="dark">Nền tối (Dark)</option>
                </NativeSelect>
              </div>
            </div>

            {project.card_layout_preset === "visual_subtitle" && (
              <div className="rounded-md border p-2.5 space-y-2 bg-muted/20">
                <div className="font-medium text-[11px]">Style phụ đề sạch & Pill badge</div>
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <label className="flex items-center justify-between border rounded px-2 py-1">
                    <span>Màu chữ</span>
                    <input
                      type="color"
                      value={subStyle.text_color.slice(0, 7)}
                      onChange={(e) => updateSubStyle({ text_color: e.target.value })}
                      className="h-5 w-7 cursor-pointer bg-transparent"
                    />
                  </label>
                  <label className="flex items-center justify-between border rounded px-2 py-1">
                    <span>Màu nền</span>
                    <input
                      type="color"
                      value={subStyle.bg_color.slice(0, 7)}
                      onChange={(e) => updateSubStyle({ bg_color: e.target.value })}
                      className="h-5 w-7 cursor-pointer bg-transparent"
                    />
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div>
                    <span>Cỡ chữ: {subStyle.font_size}px</span>
                    <input
                      type="range"
                      min={32}
                      max={54}
                      value={subStyle.font_size}
                      onChange={(e) => updateSubStyle({ font_size: Number(e.target.value) })}
                      className="w-full accent-primary"
                    />
                  </div>
                  <div>
                    <span>Alpha: {Math.round(subStyle.bg_alpha * 100)}%</span>
                    <input
                      type="range"
                      min={0}
                      max={92}
                      value={Math.round(subStyle.bg_alpha * 100)}
                      onChange={(e) => updateSubStyle({ bg_alpha: Number(e.target.value) / 100 })}
                      className="w-full accent-primary"
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between text-[11px]">
                  <span>Vị trí dọc Y: {Math.round(subStyle.y_pct * 100)}%</span>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={subStyle.show_badge}
                      onChange={(e) => updateSubStyle({ show_badge: e.target.checked })}
                    />
                    Hiện pill trên
                  </label>
                </div>
                <input
                  type="range"
                  min={52}
                  max={78}
                  value={Math.round(subStyle.y_pct * 100)}
                  onChange={(e) => updateSubStyle({ y_pct: Number(e.target.value) / 100 })}
                  className="w-full accent-primary"
                />
              </div>
            )}

            {/* Overlays / CTA Banner manager */}
            <div className="rounded-md border p-2.5 space-y-2 bg-muted/20">
              <div className="flex items-center justify-between">
                <span className="font-medium text-[11px]">Banner / Overlay ({overlays.length})</span>
                <Button size="xs" variant="outline" onClick={addOverlay}>
                  <Plus className="h-3 w-3" /> Thêm banner
                </Button>
              </div>
              {overlays.map((ov) => (
                <div key={ov.id} className="rounded border bg-background p-2 space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <Input
                      value={ov.text}
                      onChange={(e) =>
                        onUpdate({
                          ...project,
                          overlays: overlays.map((x) => (x.id === ov.id ? { ...x, text: e.target.value } : x)),
                        })
                      }
                      className="h-7 text-xs flex-1"
                    />
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7 text-destructive"
                      onClick={() => onUpdate({ ...project, overlays: overlays.filter((x) => x.id !== ov.id) })}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                    <NativeSelect
                      value={ov.anchor_seg || ""}
                      onChange={(e) =>
                        onUpdate({
                          ...project,
                          overlays: overlays.map((x) =>
                            x.id === ov.id ? { ...x, anchor_seg: e.target.value || null } : x
                          ),
                        })
                      }
                      className="h-7 text-[10px]"
                    >
                      <option value="">Cả video</option>
                      {project.segments.map((s, i) => (
                        <option key={s.id} value={s.id}>
                          Thẻ #{i + 1}
                        </option>
                      ))}
                    </NativeSelect>
                    <NativeSelect
                      value={ov.position}
                      onChange={(e) =>
                        onUpdate({
                          ...project,
                          overlays: overlays.map((x) =>
                            x.id === ov.id ? { ...x, position: e.target.value as Position } : x
                          ),
                        })
                      }
                      className="h-7 text-[10px]"
                    >
                      {POSITIONS.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </NativeSelect>
                    <div className="flex items-center gap-1">
                      <span>Y:{Math.round((ov.y_pct ?? 0.77) * 100)}%</span>
                      <input
                        type="range"
                        min={10}
                        max={85}
                        value={Math.round((ov.y_pct ?? 0.77) * 100)}
                        onChange={(e) =>
                          onUpdate({
                            ...project,
                            overlays: overlays.map((x) =>
                              x.id === ov.id ? { ...x, y_pct: Number(e.target.value) / 100 } : x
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
          </div>
        )}

        {/* TAB 3: AUDIO MIXER */}
        {tab === "audio" && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
              <div className="sm:col-span-8">
                <label className="text-muted-foreground">Giọng đọc mặc định</label>
                <NativeSelect
                  value={project.voice}
                  onChange={(e) => onUpdate({ ...project, voice: e.target.value })}
                  className="h-8 text-xs mt-1"
                >
                  {renderVoiceOptions()}
                </NativeSelect>
              </div>
              <div className="sm:col-span-4">
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full h-8 text-xs"
                  onClick={() =>
                    onUpdate({
                      ...project,
                      segments: project.segments.map((s) => ({ ...s, voice: project.voice })),
                    })
                  }
                >
                  Áp dụng tất cả
                </Button>
              </div>
            </div>

            <div className="rounded-md border p-2.5 space-y-2 bg-muted/20">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium">Tốc độ giọng đọc</span>
                <span className="tabular-nums font-semibold">{project.speed.toFixed(2)}x</span>
              </div>
              <input
                type="range"
                min={85}
                max={140}
                value={Math.round(project.speed * 100)}
                onChange={(e) => onUpdate({ ...project, speed: Number(e.target.value) / 100 })}
                className="w-full accent-primary"
              />
              <div className="flex flex-wrap gap-1">
                {SPEED_PRESETS.map((sp) => (
                  <Button
                    key={sp}
                    size="xs"
                    variant={Math.abs(project.speed - sp) < 0.01 ? "default" : "outline"}
                    onClick={() => onUpdate({ ...project, speed: sp })}
                  >
                    {sp}x
                  </Button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div>
                  <label className="text-[11px] text-muted-foreground">Khoảng nghỉ (gap)</label>
                  <Input
                    type="number"
                    step={0.05}
                    min={0}
                    max={5}
                    value={project.gap}
                    onChange={(e) => onUpdate({ ...project, gap: Number(e.target.value) || 0.25 })}
                    className="h-7 text-xs mt-1"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-muted-foreground">Thẻ câm (silent)</label>
                  <Input
                    type="number"
                    step={0.1}
                    min={0.5}
                    max={15}
                    value={project.silent}
                    onChange={(e) => onUpdate({ ...project, silent: Number(e.target.value) || 2.5 })}
                    className="h-7 text-xs mt-1"
                  />
                </div>
              </div>
            </div>

            {/* BGM Mixer */}
            <div className="rounded-md border p-2.5 space-y-2 bg-muted/20">
              <div className="flex items-center justify-between">
                <span className="font-medium text-[11px] flex items-center gap-1">
                  <Music className="h-3.5 w-3.5" /> Nhạc nền (BGM)
                </span>
                <Badge variant={project.auto_ducking ? "outline" : "success"} className="text-[10px]">
                  {project.auto_ducking ? "Tự giảm" : "Chạy đều"}
                </Badge>
              </div>
              <div className="flex items-center gap-1.5">
                <NativeSelect
                  value={bgm?.path || ""}
                  onChange={(e) => {
                    const path = e.target.value;
                    onUpdate({
                      ...project,
                      music: path
                        ? [{ id: "bgm_1", path, start: 0, end: null, volume: bgm?.volume ?? 0.16 }]
                        : [],
                    });
                  }}
                  className="h-8 text-xs flex-1"
                >
                  <option value="">Không nhạc nền</option>
                  {(materials?.music || []).map((m) => (
                    <option key={m.path} value={m.path}>
                      [{m.category || "chill"}] {m.name}
                    </option>
                  ))}
                </NativeSelect>
                {bgm?.path && (
                  <Button
                    size="icon"
                    variant="outline"
                    className="h-8 w-8 shrink-0"
                    onClick={() => onPlayAudioUrl(materialFileUrl("music", bgm.path), bgm.volume ?? 0.16)}
                    title="Nghe thử nhạc nền"
                  >
                    <Play className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-muted-foreground">
                  <span>Âm lượng nhạc nền</span>
                  <span className="tabular-nums font-medium text-foreground">
                    {Math.round((bgm?.volume ?? 0.16) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={40}
                  disabled={!bgm}
                  value={Math.round((bgm?.volume ?? 0.16) * 100)}
                  onChange={(e) => {
                    if (!bgm) return;
                    onUpdate({
                      ...project,
                      music: [{ ...bgm, volume: Number(e.target.value) / 100 }],
                    });
                  }}
                  className="w-full accent-primary"
                />
              </div>
              <label className="flex items-center justify-between text-[11px]">
                <span>Tự giảm nhạc khi có giọng nói (tắt = đều)</span>
                <Switch
                  checked={project.auto_ducking ?? false}
                  onCheckedChange={(v) => onUpdate({ ...project, auto_ducking: v })}
                />
              </label>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              <label className="flex items-center justify-between rounded-md border px-2.5 py-2">
                <span>Đợi meme xong</span>
                <Switch
                  checked={project.wait_for_memes ?? true}
                  onCheckedChange={(v) => onUpdate({ ...project, wait_for_memes: v })}
                />
              </label>
              <label className="flex items-center justify-between rounded-md border px-2.5 py-2">
                <span>Ẩn thẻ khi meme chạy</span>
                <Switch
                  checked={project.hide_card_during_meme ?? false}
                  onCheckedChange={(v) => onUpdate({ ...project, hide_card_during_meme: v })}
                />
              </label>
              <label className="flex items-center justify-between rounded-md border px-2.5 py-2 sm:col-span-2">
                <span>Tắt tiếng meme khi đang đọc TTS</span>
                <Switch
                  checked={project.mute_meme_audio_during_tts ?? true}
                  onCheckedChange={(v) => onUpdate({ ...project, mute_meme_audio_during_tts: v })}
                />
              </label>
            </div>
          </div>
        )}

        {/* TAB 4: PROJECT & EXPORT */}
        {tab === "project" && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2 items-end">
              <div>
                <label className="text-muted-foreground">Video nền</label>
                <NativeSelect
                  value={project.background?.path || ""}
                  onChange={(e) =>
                    onUpdate({ ...project, background: { ...project.background, path: e.target.value } })
                  }
                  className="h-8 text-xs mt-1"
                >
                  {(materials?.backgrounds || []).map((b) => (
                    <option key={b.path} value={b.path}>
                      {b.name}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="flex gap-1.5">
                <Input
                  type="number"
                  step={1}
                  min={0}
                  value={project.background?.start ?? 0}
                  onChange={(e) =>
                    onUpdate({
                      ...project,
                      background: { ...project.background, start: Number(e.target.value) || 0 },
                    })
                  }
                  className="h-8 text-xs"
                />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const bg = materials?.backgrounds.find((b) => b.path === project.background?.path);
                    const maxStart = Math.max(0, (bg?.duration || 120) - timeline.total - 1);
                    onUpdate({
                      ...project,
                      background: {
                        ...project.background,
                        start: Math.round(Math.random() * maxStart * 10) / 10,
                      },
                    });
                  }}
                  title="Random điểm bắt đầu"
                >
                  <Shuffle className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-muted-foreground">Watermark</label>
                <Input
                  value={project.watermark || ""}
                  onChange={(e) => onUpdate({ ...project, watermark: e.target.value || null })}
                  placeholder="@tenkenh"
                  className="h-8 text-xs mt-1"
                />
              </div>
              <div>
                <label className="text-muted-foreground">Hẹn giờ đăng (publish_at)</label>
                <Input
                  type="datetime-local"
                  value={project.publish_at || ""}
                  onChange={(e) => onUpdate({ ...project, publish_at: e.target.value || null })}
                  className="h-8 text-xs mt-1"
                />
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              <label className="flex items-center justify-between rounded-md border px-2.5 py-2">
                <span>Chống trùng lặp (Anti-dup)</span>
                <Switch
                  checked={project.anti_dup?.enabled ?? true}
                  onCheckedChange={(v) =>
                    onUpdate({
                      ...project,
                      anti_dup: { ...(project.anti_dup ?? { allow_hflip: false }), enabled: v },
                    })
                  }
                />
              </label>
              <label className="flex items-center justify-between rounded-md border px-2.5 py-2">
                <span>Lật ngang nền (hflip)</span>
                <Switch
                  checked={project.anti_dup?.allow_hflip ?? false}
                  disabled={!(project.anti_dup?.enabled ?? true)}
                  onCheckedChange={(v) =>
                    onUpdate({
                      ...project,
                      anti_dup: { ...(project.anti_dup ?? { enabled: true }), allow_hflip: v },
                    })
                  }
                />
              </label>
              <label className="flex items-center justify-between rounded-md border px-2.5 py-2 sm:col-span-2">
                <span>Giữ lại bài viết nguồn sau khi xuất</span>
                <Switch
                  checked={project.keep_posts ?? false}
                  onCheckedChange={(v) => onUpdate({ ...project, keep_posts: v })}
                />
              </label>
            </div>

            <CaptionHashtagsBox
              caption={project.caption || ""}
              hashtags={project.hashtags || []}
              editable
              onChange={(caption, hashtags) => onUpdate({ ...project, caption, hashtags })}
            />
          </div>
        )}
      </div>
    </Card>
  );
}
