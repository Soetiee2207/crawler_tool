import { Shuffle, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { ComputedTimeline } from "@/lib/timeline";
import type {
  MaterialsBundle,
  MemeItem,
  MemeTrigger,
  Position,
  Project,
  Segment,
  SfxItem,
  TextItem,
  VoiceInfo,
} from "@/types";
import { POSITIONS, type Selection } from "./types";

interface InspectorPanelProps {
  project: Project;
  timeline: ComputedTimeline;
  materials: MaterialsBundle | null;
  voices: VoiceInfo[];
  sel: Selection;
  onSelect: (sel: Selection) => void;
  onUpdate: (next: Project) => void;
}

export function InspectorPanel({
  project,
  timeline,
  materials,
  voices,
  sel,
  onSelect,
  onUpdate,
}: InspectorPanelProps) {
  const selectedSeg: Segment | null =
    sel?.type === "seg" ? project.segments.find((s) => s.id === sel.id) || null : null;
  const selectedMeme: MemeItem | null =
    sel?.type === "meme" ? project.memes.find((m) => m.id === sel.id) || null : null;
  const selectedSfx: SfxItem | null =
    sel?.type === "sfx" ? project.sfx.find((x) => x.id === sel.id) || null : null;
  const selectedText: TextItem | null =
    sel?.type === "text" ? project.texts.find((x) => x.id === sel.id) || null : null;

  return (
    <Card className="lg:col-span-7">
      <CardHeader className="pb-2 flex-row items-center justify-between space-y-0">
        <CardTitle>
          {selectedSeg
            ? `Thẻ: @${selectedSeg.username}`
            : selectedMeme
              ? "Chỉnh Meme"
              : selectedSfx
                ? "Chỉnh SFX"
                : selectedText
                  ? "Chỉnh Chữ"
                  : "Cấu hình chung"}
        </CardTitle>
        {sel && (
          <Button size="xs" variant="ghost" onClick={() => onSelect(null)}>
            Cấu hình chung
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-3 text-xs">
        {selectedSeg && (
          <>
            <div className="space-y-1">
              <label className="font-medium">Hiển thị</label>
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
              <label className="font-medium">Giọng đọc TTS</label>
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
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-muted-foreground">Giọng</label>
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
                  {voices.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div>
                <label className="text-muted-foreground">Giữ thêm (s)</label>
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
                <label className="text-muted-foreground">Tỉ lệ (scale)</label>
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
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-muted-foreground">Dời ngang X (px)</label>
                <Input
                  type="number"
                  step={10}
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
                <label className="text-muted-foreground">Dời dọc Y (px)</label>
                <Input
                  type="number"
                  step={10}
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
          </>
        )}

        {selectedMeme && (
          <div className="space-y-3">
            <div>
              <label className="font-medium">File meme</label>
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
                    {m.path}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="grid grid-cols-3 gap-2">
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
                  <option value="">Đầu video</option>
                  {project.segments.map((s, idx) => (
                    <option key={s.id} value={s.id}>
                      #{idx + 1} @{s.username}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div>
                <label className="text-muted-foreground">Thời điểm (Trigger)</label>
                <NativeSelect
                  value={selectedMeme.trigger || ((selectedMeme.anchor.edge || "start") === "end" ? "after_tts" : "start")}
                  onChange={(e) => {
                    const trig = e.target.value as MemeTrigger;
                    onUpdate({
                      ...project,
                      memes: project.memes.map((m) =>
                        m.id === selectedMeme.id
                          ? {
                              ...m,
                              trigger: trig,
                              anchor: { ...m.anchor, edge: trig === "start" ? "start" : "end" },
                            }
                          : m
                      ),
                    });
                  }}
                  className="h-8 text-xs mt-1"
                >
                  <option value="after_tts">Sau khi đọc xong</option>
                  <option value="end">35% cuối câu</option>
                  <option value="start">Đầu thẻ</option>
                </NativeSelect>
              </div>
              <div>
                <label className="text-muted-foreground">Offset (s)</label>
                <Input
                  type="number"
                  step={0.1}
                  value={selectedMeme.anchor.offset}
                  onChange={(e) =>
                    onUpdate({
                      ...project,
                      memes: project.memes.map((m) =>
                        m.id === selectedMeme.id
                          ? { ...m, anchor: { ...m.anchor, offset: Number(e.target.value) || 0 } }
                          : m
                      ),
                    })
                  }
                  className="h-8 text-xs mt-1"
                />
              </div>
            </div>
            <div className="grid grid-cols-4 gap-2">
              <div>
                <label className="text-muted-foreground">Thời lượng (2–4s)</label>
                <Input
                  type="number"
                  min={2}
                  max={4}
                  step={0.5}
                  value={selectedMeme.duration ?? 3}
                  onChange={(e) =>
                    onUpdate({
                      ...project,
                      memes: project.memes.map((m) =>
                        m.id === selectedMeme.id
                          ? { ...m, duration: Math.min(4, Math.max(2, Number(e.target.value) || 3)) }
                          : m
                      ),
                    })
                  }
                  className="h-8 text-xs mt-1"
                />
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
                  {POSITIONS.map((pos) => (
                    <option key={pos} value={pos}>
                      {pos}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div>
                <label className="text-muted-foreground">Kích thước</label>
                <Input
                  type="number"
                  min={0.15}
                  max={1}
                  step={0.05}
                  value={selectedMeme.size}
                  onChange={(e) =>
                    onUpdate({
                      ...project,
                      memes: project.memes.map((m) =>
                        m.id === selectedMeme.id ? { ...m, size: Number(e.target.value) || 0.62 } : m
                      ),
                    })
                  }
                  className="h-8 text-xs mt-1"
                />
              </div>
              <div>
                <label className="text-muted-foreground">Âm lượng</label>
                <Input
                  type="number"
                  min={0}
                  max={2}
                  step={0.1}
                  value={selectedMeme.volume}
                  onChange={(e) =>
                    onUpdate({
                      ...project,
                      memes: project.memes.map((m) =>
                        m.id === selectedMeme.id ? { ...m, volume: Number(e.target.value) || 0 } : m
                      ),
                    })
                  }
                  className="h-8 text-xs mt-1"
                />
              </div>
            </div>
            <div className="flex items-center justify-between pt-1">
              <label className="flex items-center gap-2">
                <Switch
                  checked={selectedMeme.chroma !== false}
                  onCheckedChange={(v) =>
                    onUpdate({
                      ...project,
                      memes: project.memes.map((m) =>
                        m.id === selectedMeme.id ? { ...m, chroma: v ? null : false } : m
                      ),
                    })
                  }
                />
                <span>Tách phông xanh</span>
              </label>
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
          </div>
        )}

        {selectedSfx && (
          <div className="space-y-3">
            <div>
              <label className="font-medium">File SFX</label>
              <NativeSelect
                value={selectedSfx.path}
                onChange={(e) =>
                  onUpdate({
                    ...project,
                    sfx: project.sfx.map((x) => (x.id === selectedSfx.id ? { ...x, path: e.target.value } : x)),
                  })
                }
                className="h-8 text-xs mt-1"
              >
                {(materials?.sfx || []).map((s) => (
                  <option key={s.path} value={s.path}>
                    {s.path}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="grid grid-cols-3 gap-2">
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
                  <option value="">Đầu video</option>
                  {project.segments.map((s, idx) => (
                    <option key={s.id} value={s.id}>
                      #{idx + 1} @{s.username}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div>
                <label className="text-muted-foreground">Thời điểm</label>
                <NativeSelect
                  value={selectedSfx.anchor.edge || "start"}
                  onChange={(e) =>
                    onUpdate({
                      ...project,
                      sfx: project.sfx.map((x) =>
                        x.id === selectedSfx.id
                          ? { ...x, anchor: { ...x.anchor, edge: e.target.value as "start" | "end" } }
                          : x
                      ),
                    })
                  }
                  className="h-8 text-xs mt-1"
                >
                  <option value="end">Sau khi đọc xong</option>
                  <option value="start">Đầu thẻ</option>
                </NativeSelect>
              </div>
              <div>
                <label className="text-muted-foreground">Offset (s)</label>
                <Input
                  type="number"
                  step={0.1}
                  value={selectedSfx.anchor.offset}
                  onChange={(e) =>
                    onUpdate({
                      ...project,
                      sfx: project.sfx.map((x) =>
                        x.id === selectedSfx.id
                          ? { ...x, anchor: { ...x.anchor, offset: Number(e.target.value) || 0 } }
                          : x
                      ),
                    })
                  }
                  className="h-8 text-xs mt-1"
                />
              </div>
            </div>
            <div className="flex items-end justify-between gap-2">
              <div className="w-36">
                <label className="text-muted-foreground">Âm lượng</label>
                <Input
                  type="number"
                  min={0}
                  max={2}
                  step={0.1}
                  value={selectedSfx.volume}
                  onChange={(e) =>
                    onUpdate({
                      ...project,
                      sfx: project.sfx.map((x) =>
                        x.id === selectedSfx.id ? { ...x, volume: Number(e.target.value) || 0.6 } : x
                      ),
                    })
                  }
                  className="h-8 text-xs mt-1"
                />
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
          </div>
        )}

        {selectedText && (
          <div className="space-y-3">
            <div>
              <label className="font-medium">Nội dung chữ</label>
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
                          ? { ...x, position: e.target.value as TextItem["position"] }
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

        {!sel && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-muted-foreground">Tốc độ đọc</label>
                <Input
                  type="number"
                  step={0.05}
                  min={0.7}
                  max={1.8}
                  value={project.speed}
                  onChange={(e) => onUpdate({ ...project, speed: Number(e.target.value) || 1.1 })}
                  className="h-8 text-xs mt-1"
                />
              </div>
              <div>
                <label className="text-muted-foreground">Khoảng nghỉ (gap)</label>
                <Input
                  type="number"
                  step={0.05}
                  min={0}
                  max={5}
                  value={project.gap}
                  onChange={(e) => onUpdate({ ...project, gap: Number(e.target.value) || 0.35 })}
                  className="h-8 text-xs mt-1"
                />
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

            <div className="grid grid-cols-2 gap-2 items-end">
              <div>
                <label className="text-muted-foreground">Nhạc nền</label>
                <NativeSelect
                  value={project.music[0]?.path || ""}
                  onChange={(e) => {
                    const path = e.target.value;
                    onUpdate({
                      ...project,
                      music: path
                        ? [{ id: "bgm_1", path, start: 0, end: null, volume: project.music[0]?.volume ?? 0.4 }]
                        : [],
                    });
                  }}
                  className="h-8 text-xs mt-1"
                >
                  <option value="">Không nhạc nền</option>
                  {(materials?.music || []).map((m) => (
                    <option key={m.path} value={m.path}>
                      [{m.category || "chill"}] {m.name}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div>
                <label className="text-muted-foreground">Âm lượng nhạc</label>
                <Input
                  type="number"
                  min={0}
                  max={1}
                  step={0.05}
                  disabled={!project.music.length}
                  value={project.music[0]?.volume ?? 0.4}
                  onChange={(e) => {
                    if (!project.music.length) return;
                    onUpdate({
                      ...project,
                      music: [{ ...project.music[0], volume: Number(e.target.value) || 0 }],
                    });
                  }}
                  className="h-8 text-xs mt-1"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
              <div className="sm:col-span-8">
                <label className="text-muted-foreground">Giọng đọc mặc định của video</label>
                <NativeSelect
                  value={project.voice}
                  onChange={(e) => onUpdate({ ...project, voice: e.target.value })}
                  className="h-8 text-xs mt-1"
                >
                  {voices.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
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
                  Áp dụng cho tất cả thẻ
                </Button>
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-2 pt-1">
              <label className="flex items-center justify-between rounded-md border px-3 py-2">
                <span>Đợi meme xong mới qua thẻ sau</span>
                <Switch
                  checked={project.wait_for_memes ?? true}
                  onCheckedChange={(v) => onUpdate({ ...project, wait_for_memes: v })}
                />
              </label>
              <label className="flex items-center justify-between rounded-md border px-3 py-2">
                <span>Ẩn thẻ khi meme chạy</span>
                <Switch
                  checked={project.hide_card_during_meme ?? false}
                  onCheckedChange={(v) => onUpdate({ ...project, hide_card_during_meme: v })}
                />
              </label>
              <label className="flex items-center justify-between rounded-md border px-3 py-2">
                <span>Auto Audio Ducking</span>
                <Switch
                  checked={project.auto_ducking ?? true}
                  onCheckedChange={(v) => onUpdate({ ...project, auto_ducking: v })}
                />
              </label>
              <label className="flex items-center justify-between rounded-md border px-3 py-2">
                <span>Tắt tiếng meme khi đang đọc</span>
                <Switch
                  checked={project.mute_meme_audio_during_tts ?? true}
                  onCheckedChange={(v) => onUpdate({ ...project, mute_meme_audio_during_tts: v })}
                />
              </label>
              <label className="flex items-center justify-between rounded-md border px-3 py-2">
                <span>Chống trùng lặp (Anti-dup)</span>
                <Switch
                  checked={project.anti_dup?.enabled ?? true}
                  onCheckedChange={(v) =>
                    onUpdate({
                      ...project,
                      anti_dup: {
                        ...(project.anti_dup ?? { allow_hflip: false }),
                        enabled: v,
                      },
                    })
                  }
                />
              </label>
              <label className="flex items-center justify-between rounded-md border px-3 py-2">
                <span>Lật ngang video nền (hflip)</span>
                <Switch
                  checked={project.anti_dup?.allow_hflip ?? false}
                  disabled={!(project.anti_dup?.enabled ?? true)}
                  onCheckedChange={(v) =>
                    onUpdate({
                      ...project,
                      anti_dup: {
                        ...(project.anti_dup ?? { enabled: true }),
                        allow_hflip: v,
                      },
                    })
                  }
                />
              </label>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
