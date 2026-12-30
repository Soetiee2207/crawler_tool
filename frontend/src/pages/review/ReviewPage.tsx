import { useEffect, useMemo, useRef, useState } from "react";
import { FolderOpen, Loader2, Plus, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { PickerOption } from "@/components/shared/AssetCombobox";
import { CaptionHashtagsBox } from "@/components/shared/CaptionHashtagsBox";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import {
  DEFAULT_DIRECTOR_OPTIONS,
  DirectorOptionsBar,
} from "@/components/shared/DirectorOptionsBar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useDebouncedSave } from "@/hooks/useDebouncedCallback";
import { api } from "@/lib/api";
import { countWords } from "@/lib/utils";
import type {
  AssetCatalog,
  DirectorOptions,
  MaterialsBundle,
  PacingItem,
  Project,
  ProjectSummary,
  Segment,
  VoiceInfo,
} from "@/types";
import { RawInputDialog } from "./RawInputDialog";
import { ReviewActionBar } from "./ReviewActionBar";
import { SceneCard } from "./SceneCard";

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
  onOpenPromptLibrary?: () => void;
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
  onOpenPromptLibrary,
}: ReviewPageProps) {
  const [pacingMap, setPacingMap] = useState<Record<string, PacingItem>>({});
  const [checkingPacing, setCheckingPacing] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [playingSegId, setPlayingSegId] = useState<string | null>(null);
  const [playingAll, setPlayingAll] = useState(false);
  const [hiddenImages, setHiddenImages] = useState<Record<string, string>>({});

  const [rawOpen, setRawOpen] = useState(false);
  const [regenOpen, setRegenOpen] = useState(false);
  const [regenNote, setRegenNote] = useState("");
  const [regenOpts, setRegenOpts] = useState<DirectorOptions>(DEFAULT_DIRECTOR_OPTIONS);
  const [regenerating, setRegenerating] = useState(false);
  const [cardPreviewUrl, setCardPreviewUrl] = useState<string | null>(null);
  const [cardPreviewTitle, setCardPreviewTitle] = useState("");
  const [deleteDraftId, setDeleteDraftId] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playAllStopRef = useRef(false);

  const { saveState, scheduleSave, flushSave } = useDebouncedSave<Project>(
    (p) => api.saveProject(p.id, p),
    600
  );

  useEffect(() => {
    return () => {
      playAllStopRef.current = true;
      audioRef.current?.pause();
      if (cardPreviewUrl) URL.revokeObjectURL(cardPreviewUrl);
    };
  }, [cardPreviewUrl]);

  const memeOptions: PickerOption[] = useMemo(() => {
    if (catalog?.memes.length) {
      return catalog.memes.map((m) => ({
        value: m.file_path,
        label: m.file_path.split("/").pop()?.replace(/\.\w+$/, "") || m.id,
        sublabel: m.quality_flag === "opaque_box" ? `⚠ Nền thô · ${m.context}` : m.context,
      }));
    }
    return (materials?.memes || []).map((m) => ({ value: m.path, label: m.name, sublabel: m.category }));
  }, [catalog, materials]);

  const sfxOptions: PickerOption[] = useMemo(() => {
    if (catalog?.sfx.length) {
      return catalog.sfx.map((s) => ({
        value: s.file_path,
        label: s.file_path.split("/").pop()?.split("__")[0] || s.id,
        sublabel: s.context,
      }));
    }
    return (materials?.sfx || []).map((s) => ({ value: s.path, label: s.name.split("__")[0], sublabel: s.category }));
  }, [catalog, materials]);

  const bgmOptions = useMemo(() => {
    if (catalog?.bgm.length) {
      return catalog.bgm.map((b) => ({
        path: b.file_path,
        label: `[${b.mood}] ${b.file_path.split("/").pop()?.replace(/\.\w+$/, "")}`,
      }));
    }
    return (materials?.music || []).map((m) => ({ path: m.path, label: `[${m.category || "chill"}] ${m.name}` }));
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

  function updateProject(next: Project) {
    onProjectChange(next);
    if (next.id) scheduleSave(next);
  }

  async function handleTogglePlayAll() {
    if (playingAll) {
      playAllStopRef.current = true;
      audioRef.current?.pause();
      setPlayingAll(false);
      setPlayingSegId(null);
      return;
    }
    if (!project || !project.segments.length) return;
    playAllStopRef.current = false;
    setPlayingAll(true);
    for (const seg of project.segments) {
      if (playAllStopRef.current) break;
      if (!seg.read_text.trim()) continue;
      setPlayingSegId(seg.id);
      try {
        const res = await api.tts({
          text: seg.read_text,
          voice: seg.voice || project.voice,
          precision: project.precision,
        });
        if (playAllStopRef.current) break;
        await new Promise<void>((resolve) => {
          if (!audioRef.current) audioRef.current = new Audio();
          const a = audioRef.current;
          a.pause();
          a.src = res.url;
          a.playbackRate = project.speed || 1.1;
          a.onended = () => resolve();
          a.onerror = () => resolve();
          a.play().catch(() => resolve());
        });
      } catch {
        // skip
      }
    }
    setPlayingAll(false);
    setPlayingSegId(null);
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
        toast.warning(`Kiểm tra: ${longCount} thẻ > 7.0s, ${mismatchCount} thẻ lệch chữ TTS`);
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
    playAllStopRef.current = true;
    setPlayingAll(false);
    try {
      const res = await api.tts({ text: seg.read_text, voice: seg.voice || project.voice, precision: project.precision });
      playUrl(res.url, seg.id);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function handlePreviewCard(seg: Segment) {
    if (!project) return;
    try {
      const blob = await api.renderCardBlob(seg, project.theme);
      if (cardPreviewUrl) URL.revokeObjectURL(cardPreviewUrl);
      setCardPreviewUrl(URL.createObjectURL(blob));
      setCardPreviewTitle(`@${seg.username} (${seg.kind === "post" ? "Bài gốc" : "Comment"})`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function handleSyncTts(seg: Segment) {
    if (!project) return;
    try {
      const res = await api.syncTts(seg.display_text);
      updateProject({
        ...project,
        segments: project.segments.map((s) => (s.id === seg.id ? { ...s, read_text: res.read_text } : s)),
      });
      toast.success("Đã đồng bộ lời đọc theo thẻ");
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function handleSplitScene(seg: Segment) {
    if (!project) return;
    const dur = pacingMap[seg.id]?.audio_duration || Math.max(8.5, countWords(seg.read_text) * 0.4);
    try {
      const res = await api.splitSegment({ segment: seg, audio_duration: dur, speed: project.speed });
      if (res.segments.length <= 1) return toast.info("Thẻ đã đủ ngắn");
      const idx = project.segments.findIndex((s) => s.id === seg.id);
      const nextSegs = [...project.segments];
      nextSegs.splice(idx, 1, ...res.segments);
      updateProject({ ...project, segments: nextSegs });
      toast.success("Đã tách thành 2 thẻ liên tiếp");
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  function handleDuplicateScene(idx: number) {
    if (!project) return;
    const src = project.segments[idx];
    const dup: Segment = { ...src, id: `seg_${Math.random().toString(16).slice(2, 8)}` };
    const nextSegs = [...project.segments];
    nextSegs.splice(idx + 1, 0, dup);
    updateProject({ ...project, segments: nextSegs });
    toast.success("Đã nhân bản cảnh");
  }

  function handleAddScene() {
    if (!project) return;
    const newSeg: Segment = {
      id: `seg_${Math.random().toString(16).slice(2, 8)}`,
      post_code: project.post_codes?.[0] || "",
      kind: "reply",
      code: "",
      username: "goi_y",
      verified: false,
      display_text: "Còn bạn nghĩ sao? Bình luận nhé!",
      read_text: "Còn bạn nghĩ sao? Bình luận nhé!",
      voice: project.voice,
      hold: 0,
      dx: 0,
      dy: 0,
      scale: 1,
      crop: [0, 0, 0, 0],
    };
    updateProject({ ...project, segments: [...project.segments, newSeg] });
  }

  function handleToggleOriginalImage(seg: Segment) {
    if (!project) return;
    if (seg.image_path) {
      setHiddenImages((prev) => ({ ...prev, [seg.id]: seg.image_path! }));
      updateProject({
        ...project,
        segments: project.segments.map((s) => (s.id === seg.id ? { ...s, image_path: null } : s)),
      });
    } else if (hiddenImages[seg.id]) {
      const restored = hiddenImages[seg.id];
      setHiddenImages((prev) => {
        const next = { ...prev };
        delete next[seg.id];
        return next;
      });
      updateProject({
        ...project,
        segments: project.segments.map((s) => (s.id === seg.id ? { ...s, image_path: restored } : s)),
      });
    }
  }

  async function handleRegenerate() {
    const postCode = project?.post_codes?.[0];
    if (!postCode) return;
    setRegenerating(true);
    try {
      const res = await api.aiDirect({
        post_code: postCode,
        extra_instruction: regenNote,
        target_duration: regenOpts.target_duration,
        story_style: regenOpts.story_style,
        two_pass_polish: regenOpts.two_pass_polish,
      });
      onProjectChange(res.project);
      setPacingMap({});
      setRegenOpen(false);
      setRegenNote("");
      onRefreshProjects();
      toast.success(`Đã dựng lại ${res.stats.scene_count} cảnh (${res.stats.word_count} từ)`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setRegenerating(false);
    }
  }

  async function handleRender() {
    if (!project || !project.segments.length) return;
    setRendering(true);
    try {
      await flushSave(project);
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
      setHiddenImages({});
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function handleConfirmDeleteDraft() {
    if (!deleteDraftId) return;
    try {
      await api.deleteProject(deleteDraftId);
      onRefreshProjects();
      toast.success("Đã xóa dự án nháp");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setDeleteDraftId(null);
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
                          <Button size="xs" variant="ghost" onClick={() => setDeleteDraftId(p.id)}>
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
          <ReviewActionBar
            project={project}
            totalWords={totalWords}
            estDuration={estDuration}
            saveState={saveState}
            bgmOptions={bgmOptions}
            checkingPacing={checkingPacing}
            rendering={rendering}
            playingAll={playingAll}
            canRegenerate={!!project.post_codes?.length}
            onUpdateProject={updateProject}
            onOpenRaw={() => setRawOpen(true)}
            onOpenRegenerate={() => setRegenOpen(true)}
            onTogglePlayAll={handleTogglePlayAll}
            onCheckPacing={handleCheckPacing}
            onOpenTimeline={onOpenTimeline}
            onRender={handleRender}
          />

          {(project.caption || (project.hashtags && project.hashtags.length > 0)) && (
            <CaptionHashtagsBox
              caption={project.caption}
              hashtags={project.hashtags}
              editable
              onChange={(caption, hashtags) => updateProject({ ...project, caption, hashtags })}
            />
          )}

          <div className="space-y-3">
            {project.segments.map((seg, idx) => (
              <SceneCard
                key={seg.id}
                seg={seg}
                idx={idx}
                totalScenes={project.segments.length}
                project={project}
                catalog={catalog}
                voices={voices}
                pacing={pacingMap[seg.id]}
                isPlaying={playingSegId === seg.id}
                memeOptions={memeOptions}
                sfxOptions={sfxOptions}
                hasSavedHiddenImage={!!hiddenImages[seg.id]}
                onUpdateProject={updateProject}
                onPreviewVoice={handlePreviewVoice}
                onPreviewCard={handlePreviewCard}
                onPreviewSfx={(url) => playUrl(url)}
                onSyncTts={handleSyncTts}
                onSplitScene={handleSplitScene}
                onDuplicate={handleDuplicateScene}
                onToggleOriginalImage={handleToggleOriginalImage}
              />
            ))}

            <Button variant="outline" size="sm" className="w-full border-dashed" onClick={handleAddScene}>
              <Plus className="h-4 w-4" /> Thêm cảnh mới
            </Button>
          </div>
        </>
      )}

      <RawInputDialog
        open={rawOpen}
        onOpenChange={setRawOpen}
        onOpenPromptLibrary={onOpenPromptLibrary}
        onGenerated={(proj, stats) => {
          onProjectChange(proj);
          setPacingMap({});
          setHiddenImages({});
          onRefreshProjects();
          toast.success(`Đã dựng ${stats.scene_count} cảnh (${stats.word_count} từ)`);
        }}
      />

      <Dialog open={regenOpen} onOpenChange={setRegenOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Sparkles className="h-4 w-4 text-primary" /> AI Dựng lại kịch bản
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <div className="space-y-1">
              <label className="font-medium">Yêu cầu chỉnh sửa cho AI</label>
              <Input
                value={regenNote}
                onChange={(e) => setRegenNote(e.target.value)}
                placeholder="vd: gắt hơn, bỏ bớt comment dài, dưới 45s..."
                autoFocus
              />
            </div>
            <DirectorOptionsBar
              value={regenOpts}
              onChange={setRegenOpts}
              compact
              onOpenPromptLibrary={
                onOpenPromptLibrary
                  ? () => {
                      setRegenOpen(false);
                      onOpenPromptLibrary();
                    }
                  : undefined
              }
            />
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setRegenOpen(false)}>
                Hủy
              </Button>
              <Button size="sm" onClick={handleRegenerate} disabled={regenerating}>
                {regenerating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                Dựng lại
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!cardPreviewUrl} onOpenChange={(o) => !o && setCardPreviewUrl(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm">{cardPreviewTitle}</DialogTitle>
          </DialogHeader>
          {cardPreviewUrl && (
            <div className="rounded-lg bg-zinc-200/70 dark:bg-zinc-800/70 p-3 flex justify-center">
              <img src={cardPreviewUrl} alt="Card preview" className="max-h-[70vh] w-auto rounded-lg shadow" />
            </div>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deleteDraftId}
        onOpenChange={(o) => !o && setDeleteDraftId(null)}
        title="Xóa dự án nháp?"
        description="Hành động này không thể hoàn tác."
        confirmLabel="Xóa"
        onConfirm={handleConfirmDeleteDraft}
      />
    </div>
  );
}
