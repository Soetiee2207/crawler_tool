import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Film,
  HelpCircle,
  Loader2,
  Redo2,
  ShieldCheck,
  Undo2,
  Upload,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/shared/EmptyState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useDebouncedSave } from "@/hooks/useDebouncedCallback";
import { useUndoStack } from "@/hooks/useUndoStack";
import { api, materialFileUrl } from "@/lib/api";
import { computeTimeline } from "@/lib/timeline";
import { fmtTime } from "@/lib/utils";
import type {
  MaterialsBundle,
  MemeItem,
  PreflightReport,
  Project,
  SfxItem,
  TextItem,
  VoiceInfo,
} from "@/types";
import { CanvasStage } from "./CanvasStage";
import { drawStageFrame } from "./canvasDraw";
import { InspectorPanel } from "./InspectorPanel";
import { PreflightBanner } from "./PreflightBanner";
import { TimelinePanel } from "./TimelinePanel";
import type { Selection } from "./types";

interface EditorPageProps {
  project: Project | null;
  onProjectChange: (p: Project | null) => void;
  materials: MaterialsBundle | null;
  voices: VoiceInfo[];
  defaultWatermark?: string;
  onRenderStarted: (jobId: number) => void;
  onBackToReview: () => void;
}

export function EditorPage({
  project,
  onProjectChange,
  materials,
  voices,
  defaultWatermark = "",
  onRenderStarted,
  onBackToReview,
}: EditorPageProps) {
  const [sel, setSel] = useState<Selection>(null);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [pps, setPps] = useState(28);
  const [stageMode, setStageMode] = useState<"live" | "mp4">("live");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewDirty, setPreviewDirty] = useState(false);
  const [buildingPreview, setBuildingPreview] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [preflight, setPreflight] = useState<PreflightReport | null>(null);
  const [checkingPreflight, setCheckingPreflight] = useState(false);
  const [ttsDurs, setTtsDurs] = useState<Record<string, { url: string; dur: number }>>({});

  const undoStack = useUndoStack<Project>();
  const { saveState, scheduleSave, flushSave } = useDebouncedSave<Project>(
    (p) => api.saveProject(p.id, p),
    600
  );

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const offCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const bgVideoRef = useRef<HTMLVideoElement | null>(null);
  const memeVideosRef = useRef<Map<string, HTMLVideoElement>>(new Map());
  const audioPoolRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const cardImgCache = useRef<Record<string, HTMLImageElement>>({});
  const auditionAudioRef = useRef<HTMLAudioElement | null>(null);
  const playClockRef = useRef<{ t0: number; wall0: number }>({ t0: 0, wall0: 0 });
  const tRef = useRef(0);
  tRef.current = t;

  const timeline = useMemo(
    () => (project ? computeTimeline(project, ttsDurs, materials) : null),
    [project, ttsDurs, materials]
  );

  useEffect(() => {
    undoStack.clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.id]);

  const update = useCallback(
    (next: Project, recordUndo = true) => {
      if (recordUndo && project) undoStack.push(project);
      setPreviewDirty(true);
      setPreflight(null);
      onProjectChange(next);
      if (next.id) scheduleSave(next);
    },
    [onProjectChange, project, scheduleSave, undoStack]
  );

  const handleUndo = useCallback(() => {
    if (!project) return;
    const prev = undoStack.undo(project);
    if (!prev) return;
    onProjectChange(prev);
    if (prev.id) scheduleSave(prev);
    toast.info("Đã hoàn tác");
  }, [onProjectChange, project, scheduleSave, undoStack]);

  const handleRedo = useCallback(() => {
    if (!project) return;
    const next = undoStack.redo(project);
    if (!next) return;
    onProjectChange(next);
    if (next.id) scheduleSave(next);
    toast.info("Đã làm lại");
  }, [onProjectChange, project, scheduleSave, undoStack]);

  const pauseAllMedia = useCallback(() => {
    bgVideoRef.current?.pause();
    auditionAudioRef.current?.pause();
    for (const v of memeVideosRef.current.values()) v.pause();
    for (const a of audioPoolRef.current.values()) a.pause();
  }, []);

  useEffect(() => () => pauseAllMedia(), [pauseAllMedia]);

  useEffect(() => {
    if (stageMode === "mp4") {
      setPlaying(false);
      pauseAllMedia();
    }
  }, [stageMode, pauseAllMedia]);

  useEffect(() => {
    if (!project) return;
    let cancelled = false;
    (async () => {
      for (const s of project.segments) {
        if (cancelled) break;
        const txt = s.read_text.trim();
        if (!txt) continue;
        const key = `${s.voice || project.voice}|${project.precision}|${txt}`;
        if (ttsDurs[key]) continue;
        try {
          const res = await api.tts({ text: txt, voice: s.voice || project.voice, precision: project.precision });
          if (!cancelled) setTtsDurs((prev) => ({ ...prev, [key]: { url: res.url, dur: res.duration } }));
        } catch {
          // ignore
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.id, project?.segments]);

  const syncMediaAt = useCallback(
    (curT: number, isPlaying: boolean) => {
      if (!project || !timeline) return;
      if (project.background?.path) {
        if (!bgVideoRef.current) {
          const v = document.createElement("video");
          v.muted = true;
          v.playsInline = true;
          v.preload = "auto";
          bgVideoRef.current = v;
        }
        const bgv = bgVideoRef.current;
        const src = materialFileUrl("backgrounds", project.background.path);
        if (bgv.dataset.src !== src) {
          bgv.src = src;
          bgv.dataset.src = src;
        }
        const targetBgTime = Math.max(0, (project.background.start || 0) + curT);
        if (bgv.readyState >= 1) {
          const dur = bgv.duration || 1000;
          const wrapped = dur > 0 ? targetBgTime % dur : targetBgTime;
          if (Math.abs(bgv.currentTime - wrapped) > (isPlaying ? 0.35 : 0.08)) bgv.currentTime = wrapped;
        }
        if (isPlaying && bgv.paused) bgv.play().catch(() => {});
        if (!isPlaying && !bgv.paused) bgv.pause();
      }

      const getAudio = (id: string, src: string) => {
        let a = audioPoolRef.current.get(id);
        if (!a) {
          a = new Audio();
          a.preload = "auto";
          audioPoolRef.current.set(id, a);
        }
        if (a.dataset.src !== src) {
          a.pause();
          a.src = src;
          a.dataset.src = src;
        }
        return a;
      };

      const activeIds = new Set<string>();
      let fgActive = false;

      for (const s of project.segments) {
        const span = timeline.segMap[s.id];
        const key = `${s.voice || project.voice}|${project.precision}|${s.read_text.trim()}`;
        const ttsInfo = ttsDurs[key];
        if (!span || !ttsInfo?.url) continue;
        const aid = `tts_${s.id}`;
        const a = getAudio(aid, ttsInfo.url);
        if (curT >= span.start && curT < span.readEnd) {
          activeIds.add(aid);
          fgActive = true;
          a.playbackRate = project.speed;
          a.volume = 1.0;
          const rel = Math.max(0, (curT - span.start) * project.speed);
          if (Math.abs(a.currentTime - rel) > 0.25) a.currentTime = rel;
          if (isPlaying && a.paused) a.play().catch(() => {});
        }
      }

      for (const m of project.memes) {
        const span = timeline.memes[m.id];
        if (!span) continue;
        const src = materialFileUrl("memes", m.path);
        let mv = memeVideosRef.current.get(m.id);
        if (!mv) {
          mv = document.createElement("video");
          mv.playsInline = true;
          mv.preload = "auto";
          memeVideosRef.current.set(m.id, mv);
        }
        if (mv.dataset.src !== src) {
          mv.pause();
          mv.src = src;
          mv.dataset.src = src;
        }
        if (curT >= span.start && curT <= span.end) {
          const muteForTts = (project.mute_meme_audio_during_tts ?? true) && fgActive;
          const info = materials?.memes.find((x) => x.path === m.path);
          const memeHasAudio = (info?.has_audio ?? true) && (m.volume ?? 0.85) > 0 && !muteForTts;
          if (memeHasAudio) fgActive = true;
          mv.volume = Math.min(1, m.volume ?? 0.85);
          mv.muted = !memeHasAudio;
          const rel = Math.max(0, curT - span.start);
          if (mv.readyState >= 1 && Math.abs(mv.currentTime - rel) > (isPlaying ? 0.25 : 0.08)) mv.currentTime = rel;
          if (isPlaying && mv.paused) mv.play().catch(() => {});
          if (!isPlaying && !mv.paused) mv.pause();
        } else if (!mv.paused) mv.pause();
      }

      const segWithMemeAudio = new Set(
        project.memes
          .filter((m) => {
            const info = materials?.memes.find((x) => x.path === m.path);
            return m.anchor.seg && (info?.has_audio ?? true) && (m.volume ?? 0.85) > 0;
          })
          .map((m) => m.anchor.seg!)
      );

      for (const x of project.sfx) {
        if (x.anchor.seg && segWithMemeAudio.has(x.anchor.seg) && (x.category || "reaction") !== "transition") continue;
        const span = timeline.sfx[x.id];
        if (!span) continue;
        const aid = `sfx_${x.id}`;
        const a = getAudio(aid, materialFileUrl("sfx", x.path));
        if (curT >= span.start && curT <= span.end) {
          activeIds.add(aid);
          fgActive = true;
          a.volume = Math.min(1, x.volume ?? 0.85);
          const rel = Math.max(0, curT - span.start);
          if (Math.abs(a.currentTime - rel) > 0.22) a.currentTime = rel;
          if (isPlaying && a.paused) a.play().catch(() => {});
        }
      }

      for (const mu of project.music) {
        const span = timeline.music[mu.id];
        if (!span) continue;
        const aid = `bgm_${mu.id}`;
        const a = getAudio(aid, materialFileUrl("music", mu.path));
        a.loop = true;
        if (curT >= span.start && curT <= span.end) {
          activeIds.add(aid);
          const baseVol = Math.min(0.28, mu.volume ?? 0.28);
          a.volume = (project.auto_ducking ?? true) && fgActive ? baseVol * 0.08 : baseVol;
          const rel = Math.max(0, curT - span.start);
          if (a.readyState >= 1 && Math.abs(a.currentTime - (rel % (a.duration || 1000))) > 0.4) {
            a.currentTime = rel % (a.duration || 1000);
          }
          if (isPlaying && a.paused) a.play().catch(() => {});
        }
      }

      for (const [id, a] of audioPoolRef.current.entries()) {
        if ((!isPlaying || !activeIds.has(id)) && !a.paused) a.pause();
      }
    },
    [materials, project, timeline, ttsDurs]
  );

  const drawStage = useCallback(
    (curT: number) => {
      if (!canvasRef.current || !project || !timeline) return;
      if (!offCanvasRef.current) offCanvasRef.current = document.createElement("canvas");
      drawStageFrame({
        canvas: canvasRef.current,
        off: offCanvasRef.current,
        project,
        timeline,
        curT,
        bgVideo: bgVideoRef.current,
        memeVideos: memeVideosRef.current,
        materials,
        cardImgCache: cardImgCache.current,
        defaultWatermark,
        onCardLoaded: () => drawStage(tRef.current),
      });
    },
    [defaultWatermark, materials, project, timeline]
  );

  useEffect(() => {
    if (stageMode !== "live") return;
    syncMediaAt(t, playing);
    drawStage(t);
  }, [t, playing, stageMode, syncMediaAt, drawStage]);

  useEffect(() => {
    if (!playing || !timeline || stageMode !== "live") return;
    playClockRef.current = { t0: tRef.current, wall0: performance.now() };
    let raf = 0;
    const tick = (now: number) => {
      const next = playClockRef.current.t0 + (now - playClockRef.current.wall0) / 1000;
      if (next >= timeline.total) {
        setPlaying(false);
        setT(0);
        pauseAllMedia();
        return;
      }
      setT(next);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, timeline, stageMode, pauseAllMedia]);

  // Keyboard shortcuts
  useEffect(() => {
    if (!project || !timeline) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input, textarea, select")) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d" && sel?.type === "seg") {
        e.preventDefault();
        const idx = project.segments.findIndex((s) => s.id === sel.id);
        if (idx >= 0) {
          const dup = { ...project.segments[idx], id: Math.random().toString(16).slice(2, 10) };
          const nextSegs = [...project.segments];
          nextSegs.splice(idx + 1, 0, dup);
          update({ ...project, segments: nextSegs });
          setSel({ type: "seg", id: dup.id });
        }
        return;
      }
      if (e.code === "Space" && stageMode === "live") {
        e.preventDefault();
        setPlaying((p) => !p);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setPlaying(false);
        setT((cur) => Math.max(0, cur - 1));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setPlaying(false);
        setT((cur) => Math.min(timeline.total, cur + 1));
      } else if (e.key === "Delete" && sel) {
        if (sel.type === "meme") {
          update({ ...project, memes: project.memes.filter((m) => m.id !== sel.id) });
          setSel(null);
        } else if (sel.type === "sfx") {
          update({ ...project, sfx: project.sfx.filter((x) => x.id !== sel.id) });
          setSel(null);
        } else if (sel.type === "text") {
          update({ ...project, texts: project.texts.filter((x) => x.id !== sel.id) });
          setSel(null);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handleRedo, handleUndo, project, sel, stageMode, timeline, update]);

  if (!project || !timeline) {
    return (
      <EmptyState
        icon={Film}
        title="Chưa có dự án nào đang mở"
        description="Chọn bài từ Kho bài để AI dựng kịch bản, hoặc mở một dự án nháp ở tab Duyệt AI."
        action={
          <Button size="sm" onClick={onBackToReview}>
            Mở Duyệt AI / Dự án
          </Button>
        }
      />
    );
  }

  async function handlePreflight() {
    if (!project) return;
    setCheckingPreflight(true);
    try {
      const rep = await api.preflight(project);
      setPreflight(rep);
      if (rep.ok) toast.success("Preflight đạt chuẩn — sẵn sàng xuất 1080p");
      else toast.warning(`Preflight phát hiện ${rep.warnings.length} cảnh báo`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setCheckingPreflight(false);
    }
  }

  async function handleBuildPreviewMp4() {
    if (!project) return;
    setPlaying(false);
    pauseAllMedia();
    setBuildingPreview(true);
    try {
      await flushSave(project);
      const res = await api.previewRender(project);
      setPreviewUrl(res.url);
      setPreviewDirty(false);
      setStageMode("mp4");
      toast.success("Đã dựng bản Pre-Export MP4");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBuildingPreview(false);
    }
  }

  async function handleRender() {
    if (!project) return;
    setPlaying(false);
    pauseAllMedia();
    setRendering(true);
    try {
      await flushSave(project);
      const job = await api.renderVideo(project);
      onRenderStarted(job.id);
      toast.success("Đã gửi tác vụ xuất bản chính thức 1080p");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setRendering(false);
    }
  }

  function splitTextMid(text: string): [string, string] {
    const clean = (text || "").trim();
    const words = clean.split(/\s+/).filter(Boolean);
    if (words.length < 4) return [clean, clean];
    const midChar = Math.floor(clean.length / 2);
    let bestIdx = -1;
    let bestDist = Infinity;
    for (let i = 0; i < clean.length; i++) {
      if (/[.,;!?…]/.test(clean[i])) {
        const dist = Math.abs(i - midChar);
        if (dist < bestDist && i > clean.length * 0.2 && i < clean.length * 0.8) {
          bestDist = dist;
          bestIdx = i + 1;
        }
      }
    }
    if (bestIdx > 0) return [clean.slice(0, bestIdx).trim(), clean.slice(bestIdx).trim()];
    const mid = Math.ceil(words.length / 2);
    return [words.slice(0, mid).join(" "), words.slice(mid).join(" ")];
  }

  function addSegment() {
    if (!project) return;
    const base = project.segments[0];
    const segId = Math.random().toString(16).slice(2, 10);
    const created = {
      id: segId,
      post_code: base?.post_code || "",
      kind: "reply" as const,
      code: `new_${segId}`,
      username: base?.username || "threads_user",
      avatar_path: base?.avatar_path || null,
      verified: false,
      display_text: "Nội dung thẻ mới...",
      read_text: "Nội dung thẻ mới.",
      voice: project.voice || voices[0]?.id || "",
      badge: "",
      hold: 0,
      scale: 1,
      dx: 0,
      dy: 0,
      crop: [0, 0, 0, 0] as [number, number, number, number],
    };
    const idx =
      sel?.type === "seg"
        ? project.segments.findIndex((s) => s.id === sel.id)
        : project.segments.length - 1;
    const next = [...project.segments];
    next.splice(Math.max(0, idx + 1), 0, created);
    update({ ...project, segments: next });
    setSel({ type: "seg", id: segId });
  }

  function splitSegment() {
    if (!project || sel?.type !== "seg") return;
    const idx = project.segments.findIndex((s) => s.id === sel.id);
    if (idx < 0) return;
    const cur = project.segments[idx];
    const [d1, d2] = splitTextMid(cur.display_text);
    const [r1, r2] = splitTextMid(cur.read_text || cur.display_text);
    const secondId = Math.random().toString(16).slice(2, 10);
    const first = { ...cur, display_text: d1, read_text: r1 };
    const second = { ...cur, id: secondId, code: `${cur.code}_2`, display_text: d2, read_text: r2 };
    const next = [...project.segments];
    next.splice(idx, 1, first, second);
    update({ ...project, segments: next });
    setSel({ type: "seg", id: secondId });
    toast.success("Đã tách đôi thẻ");
  }

  function mergeSegmentNext() {
    if (!project || sel?.type !== "seg") return;
    const idx = project.segments.findIndex((s) => s.id === sel.id);
    if (idx < 0 || idx >= project.segments.length - 1) return;
    const cur = project.segments[idx];
    const nxt = project.segments[idx + 1];
    const merged = {
      ...cur,
      display_text: `${cur.display_text.trim()} ${nxt.display_text.trim()}`.trim(),
      read_text: `${(cur.read_text || cur.display_text).trim()} ${(nxt.read_text || nxt.display_text).trim()}`.trim(),
    };
    const next = [...project.segments];
    next.splice(idx, 2, merged);
    update({ ...project, segments: next });
    toast.success("Đã gộp với thẻ kế tiếp");
  }

  function moveSegment(dir: -1 | 1) {
    if (!project || sel?.type !== "seg") return;
    const idx = project.segments.findIndex((s) => s.id === sel.id);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= project.segments.length) return;
    const next = [...project.segments];
    [next[idx], next[target]] = [next[target], next[idx]];
    update({ ...project, segments: next });
  }

  function duplicateSegment() {
    if (!project || sel?.type !== "seg") return;
    const idx = project.segments.findIndex((s) => s.id === sel.id);
    if (idx < 0) return;
    const dupId = Math.random().toString(16).slice(2, 10);
    const dup = { ...project.segments[idx], id: dupId };
    const next = [...project.segments];
    next.splice(idx + 1, 0, dup);
    update({ ...project, segments: next });
    setSel({ type: "seg", id: dupId });
  }

  const playAudioUrl = useCallback((url: string, volume = 0.5) => {
    auditionAudioRef.current?.pause();
    const audio = new Audio(url);
    audio.volume = Math.max(0, Math.min(1, volume));
    auditionAudioRef.current = audio;
    audio.play().catch(() => {});
  }, []);

  async function playSegmentTts(segId: string) {
    if (!project) return;
    const seg = project.segments.find((s) => s.id === segId);
    if (!seg) return;
    const text = (seg.read_text || seg.display_text || "").trim();
    if (!text) return;
    try {
      const res = await api.tts({
        text,
        voice: seg.voice || project.voice || voices[0]?.id || "",
        precision: project.precision,
        normalize: false,
      });
      setTtsDurs((prev) => ({ ...prev, [segId]: { url: res.url, dur: res.duration } }));
      auditionAudioRef.current?.pause();
      const audio = new Audio(res.url);
      audio.playbackRate = Math.max(0.75, Math.min(1.5, project.speed || 1.0));
      auditionAudioRef.current = audio;
      await audio.play();
    } catch (e) {
      toast.error(`Lỗi phát TTS: ${(e as Error).message}`);
    }
  }

  function addMeme() {
    if (!project || !materials?.memes.length) return;
    const item: MemeItem = {
      id: Math.random().toString(16).slice(2, 10),
      path: materials.memes[0].path,
      anchor: { seg: sel?.type === "seg" ? sel.id : project.segments[0]?.id || null, offset: 0, edge: "end" },
      trigger: "after_tts",
      duration: 3,
      position: "bottom-center",
      size: 0.62,
      volume: 0.3,
    };
    update({ ...project, memes: [...project.memes, item] });
    setSel({ type: "meme", id: item.id });
  }

  function addSfx() {
    if (!project || !materials?.sfx.length) return;
    const item: SfxItem = {
      id: Math.random().toString(16).slice(2, 10),
      path: materials.sfx[0].path,
      anchor: { seg: sel?.type === "seg" ? sel.id : project.segments[0]?.id || null, offset: 0, edge: "end" },
      duration: null,
      volume: 0.3,
    };
    update({ ...project, sfx: [...project.sfx, item] });
    setSel({ type: "sfx", id: item.id });
  }

  function addText() {
    if (!project) return;
    const item: TextItem = {
      id: Math.random().toString(16).slice(2, 10),
      text: "Tiêu đề nổi bật",
      anchor: { seg: sel?.type === "seg" ? sel.id : project.segments[0]?.id || null, offset: 0, edge: "start" },
      duration: 3,
      position: "top",
    };
    update({ ...project, texts: [...project.texts, item] });
    setSel({ type: "text", id: item.id });
  }

  async function handleUploadMeme(file: File | undefined) {
    if (!file) return;
    try {
      const res = await api.uploadMaterial(file, "memes");
      toast.success(`Đã thêm ${res.path}`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="p-3 flex flex-wrap items-center gap-2">
          <Input
            value={project.name}
            onChange={(e) => update({ ...project, name: e.target.value })}
            placeholder="Tên dự án..."
            className="h-8 w-52 text-xs font-medium"
          />
          <Badge variant="outline">{fmtTime(timeline.total)}</Badge>
          {saveState === "saving" && <span className="text-[11px] text-muted-foreground">Đang lưu...</span>}
          {saveState === "saved" && (
            <span className="text-[11px] text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-0.5">
              <Check className="h-3 w-3" /> Đã lưu
            </span>
          )}
          <Button size="sm" variant="outline" onClick={onBackToReview}>
            ← Duyệt AI
          </Button>
          <div className="flex items-center gap-1 border-l pl-2">
            <Button size="icon" variant="ghost" className="h-8 w-8" disabled={!undoStack.canUndo} onClick={handleUndo} title="Hoàn tác (Ctrl+Z)">
              <Undo2 className="h-3.5 w-3.5" />
            </Button>
            <Button size="icon" variant="ghost" className="h-8 w-8" disabled={!undoStack.canRedo} onClick={handleRedo} title="Làm lại (Ctrl+Shift+Z)">
              <Redo2 className="h-3.5 w-3.5" />
            </Button>
            <Popover>
              <PopoverTrigger asChild>
                <Button size="icon" variant="ghost" className="h-8 w-8" title="Phím tắt">
                  <HelpCircle className="h-3.5 w-3.5" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-64 p-3 text-xs space-y-1.5">
                <div className="font-semibold mb-1">Phím tắt Editor</div>
                <div className="flex justify-between"><span>Phát / Dừng</span><kbd className="rounded border px-1">Space</kbd></div>
                <div className="flex justify-between"><span>Tua ±1 giây</span><kbd className="rounded border px-1">← / →</kbd></div>
                <div className="flex justify-between"><span>Hoàn tác / Làm lại</span><kbd className="rounded border px-1">Ctrl+Z / Shift+Z</kbd></div>
                <div className="flex justify-between"><span>Nhân bản thẻ</span><kbd className="rounded border px-1">Ctrl+D</kbd></div>
                <div className="flex justify-between"><span>Xóa mục chọn</span><kbd className="rounded border px-1">Delete</kbd></div>
              </PopoverContent>
            </Popover>
          </div>

          <div className="ml-auto flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border text-xs cursor-pointer hover:bg-accent">
              <Upload className="h-3.5 w-3.5" /> Thêm meme
              <input type="file" accept="video/*,.gif" className="hidden" onChange={(e) => handleUploadMeme(e.target.files?.[0])} />
            </label>
            <Button size="sm" variant="outline" onClick={handlePreflight} disabled={checkingPreflight}>
              {checkingPreflight ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
              Preflight
            </Button>
            <Button size="sm" variant="outline" onClick={handleBuildPreviewMp4} disabled={buildingPreview}>
              {buildingPreview ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />}
              Xem trước MP4
            </Button>
            <Button size="sm" onClick={handleRender} disabled={rendering}>
              {rendering ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Film className="h-3.5 w-3.5" />}
              Xuất 1080p
            </Button>
          </div>
        </CardContent>
      </Card>

      {preflight && <PreflightBanner preflight={preflight} />}

      <div className="grid gap-4 lg:grid-cols-12">
        <CanvasStage
          canvasRef={canvasRef}
          stageMode={stageMode}
          onStageModeChange={setStageMode}
          previewUrl={previewUrl}
          previewDirty={previewDirty}
          buildingPreview={buildingPreview}
          onBuildPreview={handleBuildPreviewMp4}
          playing={playing}
          onTogglePlay={() => setPlaying((p) => !p)}
          t={t}
          total={timeline.total}
          onSeek={(nextT) => {
            setPlaying(false);
            setT(nextT);
          }}
        />
        <InspectorPanel
          project={project}
          timeline={timeline}
          materials={materials}
          voices={voices}
          sel={sel}
          onSelect={setSel}
          onUpdate={update}
          onPlaySegmentTts={playSegmentTts}
          onPlayAudioUrl={playAudioUrl}
          onSplitSegment={splitSegment}
          onMergeSegment={mergeSegmentNext}
          onMoveSegment={moveSegment}
          onDuplicateSegment={duplicateSegment}
        />
      </div>

      <TimelinePanel
        project={project}
        timeline={timeline}
        sel={sel}
        onSelect={(nextSel, seekTo) => {
          setSel(nextSel);
          if (seekTo !== undefined) setT(seekTo);
        }}
        t={t}
        onSeek={(nextT) => {
          setPlaying(false);
          setT(nextT);
        }}
        pps={pps}
        onPpsChange={setPps}
        onAddSegment={addSegment}
        onSplitSegment={splitSegment}
        onMergeSegment={mergeSegmentNext}
        onMoveSegment={moveSegment}
        onAddText={addText}
        onAddMeme={addMeme}
        onAddSfx={addSfx}
      />
    </div>
  );
}
