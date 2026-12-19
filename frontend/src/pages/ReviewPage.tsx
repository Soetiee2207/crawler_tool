import { useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Clock,
  Eye,
  Film,
  FolderOpen,
  Loader2,
  Play,
  Scissors,
  Sparkles,
  Trash2,
  Volume2,
  Wand2,
} from "lucide-react";
import { toast } from "sonner";
import { AssetCombobox, type PickerOption } from "@/components/AssetCombobox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { InfoTip } from "@/components/ui/tooltip";
import { api, materialFileUrl } from "@/lib/api";
import { countWords, estimateLines } from "@/lib/utils";
import type {
  AssetCatalog,
  MaterialsBundle,
  PacingItem,
  Project,
  ProjectSummary,
  Segment,
  VoiceInfo,
} from "@/types";

interface ReviewPageProps {
  project: Project | null;
  onProjectChange: (p: Project | null) => void;
  projectsList: ProjectSummary[];
  onRefreshProjects: () => void;
  catalog: AssetCatalog | null;
  materials: MaterialsBundle | null;
  voices: VoiceInfo[];
  onOpenTimeline: () => void;
  onGotoLibrary: () => void;
  onRenderStarted: (jobId: number) => void;
}

export function ReviewPage({
  project,
  onProjectChange,
  projectsList,
  onRefreshProjects,
  catalog,
  materials,
  voices,
  onOpenTimeline,
  onGotoLibrary,
  onRenderStarted,
}: ReviewPageProps) {
  const [pacingMap, setPacingMap] = useState<Record<string, PacingItem>>({});
  const [checkingPacing, setCheckingPacing] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [playingSegId, setPlayingSegId] = useState<string | null>(null);

  const [rawOpen, setRawOpen] = useState(false);
  const [rawUser, setRawUser] = useState("tac_gia");
  const [rawPost, setRawPost] = useState("");
  const [rawComments, setRawComments] = useState("");
  const [rawExtra, setRawExtra] = useState("");
  const [generating, setGenerating] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);

  const memeOptions: PickerOption[] = useMemo(() => {
    if (catalog?.memes.length) {
      return catalog.memes.map((m) => ({
        value: m.file_path,
        label: m.file_path.split("/").pop()?.replace(/\.\w+$/, "") || m.id,
        sublabel: m.quality_flag === "opaque_box" ? `⚠ Nền thô · ${m.context}` : m.context,
      }));
    }
    return (materials?.memes || []).map((m) => ({
      value: m.path,
      label: m.name,
      sublabel: m.category,
    }));
  }, [catalog, materials]);

  const sfxOptions: PickerOption[] = useMemo(() => {
    if (catalog?.sfx.length) {
      return catalog.sfx.map((s) => ({
        value: s.file_path,
        label: s.file_path.split("/").pop()?.split("__")[0] || s.id,
        sublabel: s.context,
      }));
    }
    return (materials?.sfx || []).map((s) => ({
      value: s.path,
      label: s.name.split("__")[0],
      sublabel: s.category,
    }));
  }, [catalog, materials]);

  const bgmOptions = useMemo(() => {
    if (catalog?.bgm.length) {
      return catalog.bgm.map((b) => ({
        path: b.file_path,
        label: `[${b.mood}] ${b.file_path.split("/").pop()?.replace(/\.\w+$/, "")}`,
      }));
    }
    return (materials?.music || []).map((m) => ({
      path: m.path,
      label: `[${m.category || "chill"}] ${m.name}`,
    }));
  }, [catalog, materials]);

  function playUrl(url: string, segId?: string) {
    if (!audioRef.current) audioRef.current = new Audio();
    const a = audioRef.current;
    a.pause();
    a.src = url;
    a.onended = () => setPlayingSegId(null);
    setPlayingSegId(segId || null);
    a.play().catch(() => setPlayingSegId(null));
  }

  async function updateProject(next: Project) {
    onProjectChange(next);
    if (next.id) {
      api.saveProject(next.id, next).catch(() => {});
    }
  }

  async function handleGenerateRaw() {
    if (!rawPost.trim()) return toast.error("Nhập nội dung bài viết");
    setGenerating(true);
    try {
      const res = await api.aiDirect({
        raw_post_username: rawUser,
        raw_post_text: rawPost,
        raw_comments_text: rawComments,
        extra_instruction: rawExtra,
      });
      onProjectChange(res.project);
      setPacingMap({});
      setRawOpen(false);
      onRefreshProjects();
      toast.success(`Đã dựng ${res.stats.scene_count} cảnh (${res.stats.word_count} từ)`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setGenerating(false);
    }
  }

  async function handleCheckPacing() {
    if (!project) return;
    setCheckingPacing(true);
    try {
      const res = await api.checkPacing({
        segments: project.segments,
        voice: project.voice,
        precision: project.precision,
        speed: project.speed,
      });
      const map: Record<string, PacingItem> = {};
      for (const item of res.items) map[item.seg_id] = item;
      setPacingMap(map);
      const longCount = res.items.filter((x) => x.too_long).length;
      const mismatchCount = res.items.filter((x) => x.text_mismatch).length;
      if (longCount > 0 || mismatchCount > 0) {
        toast.warning(
          `Kiểm tra: ${longCount} thẻ > 7.0s, ${mismatchCount} thẻ lệch chữ TTS`
        );
      } else {
        toast.success("Nhịp đọc & đồng bộ chữ ổn định (≤ 7.0s)");
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setCheckingPacing(false);
    }
  }

  async function handlePreviewVoice(seg: Segment) {
    if (!project || !seg.read_text.trim()) return;
    try {
      const res = await api.tts({
        text: seg.read_text,
        voice: seg.voice || project.voice,
        precision: project.precision,
      });
      playUrl(res.url, seg.id);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function handleSyncTts(seg: Segment) {
    if (!project) return;
    try {
      const res = await api.syncTts(seg.display_text);
      const nextSegs = project.segments.map((s) => (s.id === seg.id ? { ...s, read_text: res.read_text } : s));
      await updateProject({ ...project, segments: nextSegs });
      toast.success("Đã đồng bộ lời đọc theo thẻ");
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function handleSplitScene(seg: Segment) {
    if (!project) return;
    const pacing = pacingMap[seg.id];
    const dur = pacing?.audio_duration || Math.max(8.5, countWords(seg.read_text) * 0.4);
    try {
      const res = await api.splitSegment({
        segment: seg,
        audio_duration: dur,
        speed: project.speed,
      });
      if (res.segments.length <= 1) return toast.info("Thẻ đã đủ ngắn");
      const idx = project.segments.findIndex((s) => s.id === seg.id);
      const nextSegs = [...project.segments];
      nextSegs.splice(idx, 1, ...res.segments);
      await updateProject({ ...project, segments: nextSegs });
      toast.success("Đã tách thành 2 thẻ liên tiếp");
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function handleRender() {
    if (!project || !project.segments.length) return;
    setRendering(true);
    try {
      await api.saveProject(project.id, project);
      const job = await api.renderVideo(project);
      onRenderStarted(job.id);
      toast.success("Đã gửi tác vụ Render video");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setRendering(false);
    }
  }

  async function handleOpenDraft(id: string) {
    try {
      const p = await api.getProject(id);
      p.id = id;
      onProjectChange(p);
      setPacingMap({});
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function handleDeleteDraft(id: string) {
    try {
      await api.deleteProject(id);
      onRefreshProjects();
      toast.success("Đã xóa dự án nháp");
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  const totalWords = useMemo(
    () => (project ? project.segments.reduce((acc, s) => acc + countWords(s.read_text), 0) : 0),
    [project]
  );

  const estDuration = useMemo(() => {
    if (!project) return 0;
    const hasAllPacing = project.segments.every((s) => pacingMap[s.id]);
    if (hasAllPacing) {
      return Math.round(
        project.segments.reduce((acc, s) => acc + (pacingMap[s.id]?.effective_duration || 2.5) + project.gap, 0.5)
      );
    }
    return Math.round(Math.max(10, totalWords / 3 + project.segments.length * 0.4));
  }, [project, pacingMap, totalWords]);

  return (
    <div className="space-y-4">
      {!project ? (
        <div className="space-y-6">
          <Card>
            <CardContent className="flex flex-wrap items-center justify-between gap-4 p-6">
              <div className="space-y-1">
                <h2 className="text-base font-semibold">Duyệt kịch bản AI</h2>
                <div className="text-xs text-muted-foreground">Chọn bài từ Kho bài hoặc dán trực tiếp nội dung thô</div>
              </div>
              <div className="flex items-center gap-2">
                <Button variant="outline" onClick={onGotoLibrary}>
                  <FolderOpen className="h-4 w-4" /> Mở Kho bài
                </Button>
                <Button onClick={() => setRawOpen(true)}>
                  <Sparkles className="h-4 w-4" /> Dán bài &amp; comment thô
                </Button>
              </div>
            </CardContent>
          </Card>

          {projectsList.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Dự án đang dở ({projectsList.length})
              </div>
              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                {projectsList.map((p) => (
                  <Card key={p.id} className="hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors">
                    <CardContent className="p-4 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-medium truncate">
                          {p.name || (p.usernames.length ? `@${p.usernames.join(", @")}` : "Dự án mới")}
                        </div>
                        <Badge variant="secondary">{p.segments} thẻ</Badge>
                      </div>
                      <p className="text-xs text-muted-foreground line-clamp-2 min-h-[32px]">{p.preview}</p>
                      <div className="flex items-center justify-between pt-1">
                        <span className="text-[11px] text-muted-foreground">
                          {p.memes} meme · {p.sfx} sfx
                        </span>
                        <div className="flex gap-1">
                          <Button size="xs" variant="ghost" onClick={() => handleDeleteDraft(p.id)}>
                            <Trash2 className="h-3.5 w-3.5 text-destructive" />
                          </Button>
                          <Button size="xs" onClick={() => handleOpenDraft(p.id)}>
                            Mở duyệt
                          </Button>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Sticky Action Bar */}
          <Card className="sticky top-15 z-30 border-zinc-200/90 dark:border-zinc-800 shadow-sm">
            <CardContent className="p-3 flex flex-wrap items-center gap-2.5">
              <Input
                value={project.name}
                onChange={(e) => updateProject({ ...project, name: e.target.value })}
                placeholder="Tên video..."
                className="h-8 w-52 text-xs font-medium"
              />

              <Badge variant={totalWords >= 110 && totalWords <= 160 ? "success" : "warning"}>
                {totalWords} từ
              </Badge>
              <Badge variant="outline" className="gap-1">
                <Clock className="h-3 w-3" /> ~{estDuration}s
              </Badge>

              <NativeSelect
                value={project.music[0]?.path || ""}
                onChange={(e) => {
                  const path = e.target.value;
                  updateProject({
                    ...project,
                    music: path ? [{ id: "bgm_1", path, start: 0, end: null, volume: 0.4 }] : [],
                  });
                }}
                className="h-8 w-52 text-xs"
              >
                <option value="">Không nhạc nền</option>
                {bgmOptions.map((b) => (
                  <option key={b.path} value={b.path}>
                    {b.label}
                  </option>
                ))}
              </NativeSelect>

              <div className="flex items-center gap-1.5 rounded-md border px-2 h-8 text-xs">
                <span>Ducking</span>
                <Switch
                  checked={project.auto_ducking ?? true}
                  onCheckedChange={(v) => updateProject({ ...project, auto_ducking: v })}
                />
              </div>

              <div className="flex items-center gap-1.5 rounded-md border px-2 h-8 text-xs">
                <span>Card trắng</span>
                <Switch
                  checked={project.theme === "light"}
                  onCheckedChange={(v) => updateProject({ ...project, theme: v ? "light" : "dark" })}
                />
              </div>

              <div className="ml-auto flex items-center gap-2">
                <Button size="sm" variant="outline" onClick={() => setRawOpen(true)}>
                  <Wand2 className="h-3.5 w-3.5" /> Tạo mới
                </Button>
                <Button size="sm" variant="outline" onClick={handleCheckPacing} disabled={checkingPacing}>
                  {checkingPacing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Volume2 className="h-3.5 w-3.5" />}
                  Kiểm tra nhịp
                </Button>
                <Button size="sm" variant="outline" onClick={onOpenTimeline}>
                  <Eye className="h-3.5 w-3.5" /> Pre-Export &amp; Xem trước
                </Button>
                <Button size="sm" onClick={handleRender} disabled={rendering}>
                  {rendering ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Film className="h-3.5 w-3.5" />}
                  Tạo TTS &amp; Xuất
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Scenes List */}
          <div className="space-y-3">
            {project.segments.map((seg, idx) => {
              const pacing = pacingMap[seg.id];
              const estLines = pacing?.lines ?? estimateLines(seg.display_text, seg.kind === "reply");
              const tooManyLines = estLines > 5;
              const tooLongAudio = pacing?.too_long ?? false;
              const textMismatch = pacing?.text_mismatch ?? false;

              const memeItem = project.memes.find((m) => m.anchor.seg === seg.id) || null;
              const sfxItem = project.sfx.find((x) => x.anchor.seg === seg.id) || null;

              return (
                <Card key={seg.id} className="overflow-hidden">
                  <CardContent className="p-3.5 space-y-3">
                    {/* Scene Header */}
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-muted text-xs font-semibold">
                        {idx + 1}
                      </span>
                      <Badge variant={seg.kind === "post" ? "default" : "secondary"}>
                        {seg.kind === "post" ? "Bài gốc" : "Comment"}
                      </Badge>
                      <span className="text-xs font-medium">@{seg.username}</span>

                      {seg.image_path && <Badge variant="outline">Có ảnh gốc</Badge>}
                      {tooManyLines && <Badge variant="warning">{estLines} dòng (&gt;5)</Badge>}
                      {textMismatch && (
                        <Badge variant="warning">
                          Lệch chữ {Math.round((pacing?.text_diff_ratio || 0) * 100)}%
                        </Badge>
                      )}
                      {seg.image_path && (
                        <Badge variant="secondary">Có ảnh</Badge>
                      )}
                      {pacing && (
                        <Badge variant={tooLongAudio ? "warning" : "outline"}>
                          {pacing.effective_duration}s
                        </Badge>
                      )}

                      <div className="ml-auto flex items-center gap-1.5">
                        {textMismatch && (
                          <Button size="xs" variant="outline" onClick={() => handleSyncTts(seg)}>
                            Đồng bộ TTS
                          </Button>
                        )}
                        <NativeSelect
                          value={seg.voice || project.voice}
                          onChange={(e) => {
                            const next = [...project.segments];
                            next[idx] = { ...seg, voice: e.target.value };
                            updateProject({ ...project, segments: next });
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
                          <Button size="xs" variant="outline" onClick={() => handleSplitScene(seg)}>
                            <Scissors className="h-3 w-3" /> Tách đôi
                          </Button>
                        )}

                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7"
                          disabled={idx === 0}
                          onClick={() => {
                            const next = [...project.segments];
                            [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                            updateProject({ ...project, segments: next });
                          }}
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7"
                          disabled={idx === project.segments.length - 1}
                          onClick={() => {
                            const next = [...project.segments];
                            [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
                            updateProject({ ...project, segments: next });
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
                            updateProject({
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

                    {/* Display vs TTS text */}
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
                            updateProject({ ...project, segments: next });
                          }}
                          className="text-xs resize-none"
                        />
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                          <span className="font-medium text-foreground">Giọng đọc TTS</span>
                          <button
                            type="button"
                            onClick={() => handlePreviewVoice(seg)}
                            className="inline-flex items-center gap-1 text-primary hover:underline cursor-pointer"
                          >
                            <Play className="h-3 w-3" />
                            {playingSegId === seg.id ? "Đang phát" : "Nghe thử"}
                          </button>
                        </div>
                        <Textarea
                          rows={3}
                          value={seg.read_text}
                          onChange={(e) => {
                            const next = [...project.segments];
                            next[idx] = { ...seg, read_text: e.target.value };
                            updateProject({ ...project, segments: next });
                          }}
                          className="text-xs resize-none"
                        />
                      </div>
                    </div>

                    {/* Meme + SFX Footer */}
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
                              updateProject({ ...project, memes: others });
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
                              updateProject({ ...project, memes: [...others, nextMeme] });
                            }
                          }}
                        />
                        {memeItem && (
                          <NativeSelect
                            value={memeItem.trigger || ((memeItem.anchor.edge || "end") === "end" ? "after_tts" : "start")}
                            onChange={(e) => {
                              const trig = e.target.value as "after_tts" | "end" | "start";
                              updateProject({
                                ...project,
                                memes: project.memes.map((m) =>
                                  m.id === memeItem.id
                                    ? {
                                        ...m,
                                        trigger: trig,
                                        anchor: { ...m.anchor, edge: trig === "start" ? "start" : "end" },
                                      }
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
                            updateProject({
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
                          onPreview={(path) => playUrl(materialFileUrl("sfx", path))}
                          onChange={(path) => {
                            const others = project.sfx.filter((x) => x.anchor.seg !== seg.id);
                            if (!path) {
                              updateProject({ ...project, sfx: others });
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
                              updateProject({ ...project, sfx: [...others, nextSfx] });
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
                              updateProject({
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
            })}
          </div>
        </>
      )}

      {/* Raw Input AI Dialog */}
      <Dialog open={rawOpen} onOpenChange={setRawOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-primary" /> Tạo kịch bản AI từ nội dung thô
              <InfoTip text="Dán bài Threads và 10–30 comment thô (mỗi dòng 1 comment, dạng '@user: nội dung'). AI sẽ lọc 4–6 comment hay nhất và viết lại kịch bản 110–160 từ." />
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <label className="text-xs font-medium">Tác giả bài gốc</label>
              <Input value={rawUser} onChange={(e) => setRawUser(e.target.value)} placeholder="tac_gia" />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Nội dung bài viết</label>
              <Textarea
                rows={4}
                value={rawPost}
                onChange={(e) => setRawPost(e.target.value)}
                placeholder="Dán nội dung bài viết Threads..."
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Danh sách comment thô</label>
              <Textarea
                rows={6}
                value={rawComments}
                onChange={(e) => setRawComments(e.target.value)}
                placeholder="@user1: Comment thứ nhất&#10;@user2: Comment thứ hai..."
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Ghi chú thêm (tùy chọn)</label>
              <Input
                value={rawExtra}
                onChange={(e) => setRawExtra(e.target.value)}
                placeholder="vd: Giữ giọng cà khịa, tập trung vào comment gắt"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setRawOpen(false)}>
                Hủy
              </Button>
              <Button onClick={handleGenerateRaw} disabled={generating}>
                {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                Dựng kịch bản AI
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
