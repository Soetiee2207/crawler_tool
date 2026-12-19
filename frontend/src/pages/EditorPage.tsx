import { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Eye,
  Film,
  Loader2,
  Pause,
  Play,
  Plus,
  ShieldCheck,
  Shuffle,
  Trash2,
  Upload,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api, materialFileUrl, materialThumbUrl } from "@/lib/api";
import { computeTimeline } from "@/lib/timeline";
import { fmtTime } from "@/lib/utils";
import type {
  MaterialsBundle,
  MemeItem,
  MemeTrigger,
  Position,
  PreflightReport,
  Project,
  Segment,
  SfxItem,
  TextItem,
  VoiceInfo,
} from "@/types";

interface EditorPageProps {
  project: Project | null;
  onProjectChange: (p: Project | null) => void;
  materials: MaterialsBundle | null;
  voices: VoiceInfo[];
  defaultWatermark?: string;
  onRenderStarted: (jobId: number) => void;
  onBackToReview: () => void;
}

const POSITIONS: Position[] = [
  "top-left", "top-center", "top-right",
  "middle-left", "middle-center", "middle-right",
  "bottom-left", "bottom-center", "bottom-right",
];

type Selection =
  | { type: "seg"; id: string }
  | { type: "meme"; id: string }
  | { type: "sfx"; id: string }
  | { type: "text"; id: string }
  | { type: "music"; id: string }
  | null;

function chromaDraw(
  ctx: CanvasRenderingContext2D,
  off: HTMLCanvasElement,
  octx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  keyHex: string | null | undefined,
  dx: number,
  dy: number,
  dw: number,
  dh: number
) {
  if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
  if (!keyHex) {
    ctx.drawImage(video, dx, dy, dw, dh);
    return;
  }
  const w = Math.max(2, Math.round(dw));
  const h = Math.max(2, Math.round(dh));
  if (off.width !== w || off.height !== h) {
    off.width = w;
    off.height = h;
  }
  octx.clearRect(0, 0, w, h);
  octx.drawImage(video, 0, 0, w, h);
  const imgData = octx.getImageData(0, 0, w, h);
  const d = imgData.data;
  const kr = parseInt(keyHex.slice(2, 4), 16);
  const kg = parseInt(keyHex.slice(4, 6), 16);
  const kb = parseInt(keyHex.slice(6, 8), 16);
  const threshSq = (0.32 * 255 * 1.7) ** 2;
  for (let i = 0; i < d.length; i += 4) {
    const dr = d[i] - kr;
    const dg = d[i + 1] - kg;
    const db = d[i + 2] - kb;
    if (dr * dr + dg * dg + db * db < threshSq) {
      d[i + 3] = 0;
    }
  }
  octx.putImageData(imgData, 0, 0);
  ctx.drawImage(off, dx, dy, dw, dh);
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

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const offCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const bgVideoRef = useRef<HTMLVideoElement | null>(null);
  const memeVideosRef = useRef<Map<string, HTMLVideoElement>>(new Map());
  const audioPoolRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const cardImgCache = useRef<Record<string, HTMLImageElement>>({});
  const playClockRef = useRef<{ t0: number; wall0: number }>({ t0: 0, wall0: 0 });
  const tRef = useRef(0);
  tRef.current = t;

  const timeline = useMemo(
    () => (project ? computeTimeline(project, ttsDurs, materials) : null),
    [project, ttsDurs, materials]
  );

  function update(next: Project) {
    setPreviewDirty(true);
    setPreflight(null);
    onProjectChange(next);
    if (next.id) api.saveProject(next.id, next).catch(() => {});
  }

  function pauseAllMedia() {
    bgVideoRef.current?.pause();
    for (const v of memeVideosRef.current.values()) v.pause();
    for (const a of audioPoolRef.current.values()) a.pause();
  }

  useEffect(() => {
    return () => pauseAllMedia();
  }, []);

  useEffect(() => {
    if (stageMode === "mp4") {
      setPlaying(false);
      pauseAllMedia();
    }
  }, [stageMode]);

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
          const res = await api.tts({
            text: txt,
            voice: s.voice || project.voice,
            precision: project.precision,
          });
          if (!cancelled) {
            setTtsDurs((prev) => ({ ...prev, [key]: { url: res.url, dur: res.duration } }));
          }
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

  function syncMediaAt(curT: number, isPlaying: boolean) {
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
        if (Math.abs(bgv.currentTime - wrapped) > (isPlaying ? 0.35 : 0.08)) {
          bgv.currentTime = wrapped;
        }
      }
      if (isPlaying && bgv.paused) bgv.play().catch(() => {});
      if (!isPlaying && !bgv.paused) bgv.pause();
    }

    const getAudio = (id: string, src: string): HTMLAudioElement => {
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
        if (mv.readyState >= 1 && Math.abs(mv.currentTime - rel) > (isPlaying ? 0.25 : 0.08)) {
          mv.currentTime = rel;
        }
        if (isPlaying && mv.paused) mv.play().catch(() => {});
        if (!isPlaying && !mv.paused) mv.pause();
      } else if (!mv.paused) {
        mv.pause();
      }
    }

    // Enforce mutually exclusive reaction SFX in live preview when meme on same seg has audio
    const segWithMemeAudio = new Set(
      project.memes
        .filter((m) => {
          const info = materials?.memes.find((x) => x.path === m.path);
          return m.anchor.seg && (info?.has_audio ?? true) && (m.volume ?? 0.85) > 0;
        })
        .map((m) => m.anchor.seg!)
    );

    for (const x of project.sfx) {
      if (x.anchor.seg && segWithMemeAudio.has(x.anchor.seg) && (x.category || "reaction") !== "transition") {
        continue;
      }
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
      if (!isPlaying || !activeIds.has(id)) {
        if (!a.paused) a.pause();
      }
    }
  }

  function drawStage(curT: number) {
    const canvas = canvasRef.current;
    if (!canvas || !project || !timeline) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    if (!offCanvasRef.current) offCanvasRef.current = document.createElement("canvas");
    const off = offCanvasRef.current;
    const octx = off.getContext("2d", { willReadFrequently: true });

    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = "#18181b";
    ctx.fillRect(0, 0, w, h);

    const bgv = bgVideoRef.current;
    if (bgv && bgv.readyState >= 2 && bgv.videoWidth) {
      const vw = bgv.videoWidth;
      const vh = bgv.videoHeight;
      const scale = Math.max(w / vw, h / vh);
      const dw = vw * scale;
      const dh = vh * scale;
      ctx.drawImage(bgv, (w - dw) / 2, (h - dh) / 2, dw, dh);
    } else if (project.background?.path) {
      const bgImg = new Image();
      bgImg.src = materialThumbUrl("backgrounds", project.background.path);
      if (bgImg.complete) ctx.drawImage(bgImg, 0, 0, w, h);
    }

    const activeMemes = project.memes.filter((m) => {
      const sp = timeline.memes[m.id];
      return sp && curT >= sp.start && curT <= sp.end;
    });

    const hideCard = (project.hide_card_during_meme ?? false) && activeMemes.length > 0;
    const activeSeg = project.segments.find((s, i) => {
      const cur = timeline.segMap[s.id];
      const nxt = project.segments[i + 1] ? timeline.segMap[project.segments[i + 1].id] : null;
      return cur && curT >= cur.start && curT < (nxt ? nxt.start : timeline.total);
    });

    let cardBottomPx: number | null = null;
    if (activeSeg) {
      const cacheKey = JSON.stringify([
        activeSeg.display_text,
        activeSeg.username,
        activeSeg.kind,
        activeSeg.image_path,
        activeSeg.avatar_path,
        project.theme,
      ]);
      const drawCard = (img: HTMLImageElement) => {
        const scaleFactor = (w / 1080) * (activeSeg.scale || 1);
        const cw = img.width * scaleFactor;
        const ch = img.height * scaleFactor;
        const bandTop = (190 / 1920) * h;
        const bandH = ((1080 - 190) / 1920) * h;
        const wmLimit = (1615 / 1920) * h - 4;
        const x = (w - cw) / 2 + (activeSeg.dx || 0) * (w / 1080);
        let y = bandTop + (bandH - ch) / 2 + (activeSeg.dy || 0) * (w / 1080);
        if ((activeSeg.dy || 0) === 0 && y + ch > wmLimit) {
          y = Math.max(20, wmLimit - ch);
        }
        cardBottomPx = y + ch;
        if (!hideCard) ctx.drawImage(img, x, y, cw, ch);
      };
      if (cardImgCache.current[cacheKey]) {
        drawCard(cardImgCache.current[cacheKey]);
      } else if (!hideCard) {
        api
          .renderCardBlob(activeSeg, project.theme)
          .then((blob) => {
            const img = new Image();
            img.onload = () => {
              cardImgCache.current[cacheKey] = img;
              drawStage(tRef.current);
            };
            img.src = URL.createObjectURL(blob);
          })
          .catch(() => {});
      }
    }

    for (const m of activeMemes) {
      const mv = memeVideosRef.current.get(m.id);
      const info = materials?.memes.find((x) => x.path === m.path);
      const srcW = info?.width || 668;
      const srcH = info?.height || 380;
      const scale = w / 1080;
      let mw = Math.min(920, Math.max(520, 1080 * (m.size || 0.62))) * scale;
      let mh = mw * (srcH / srcW);
      const minH = 300 * scale;
      if (mh < minH) {
        const candW = minH * (srcW / srcH);
        if (candW <= 920 * scale) {
          mw = candW;
          mh = minH;
        } else {
          mw = 920 * scale;
          mh = mw * (srcH / srcW);
        }
      }
      const wmY = (1615 / 1920) * h;
      const zoneTopBase = (1095 / 1920) * h;
      const zoneBottomBase = (1595 / 1920) * h;
      const availMaxH = cardBottomPx ? Math.max(120 * scale, wmY - 4 - (cardBottomPx + 4)) : 480 * scale;
      const maxH = Math.min(480 * scale, availMaxH);
      if (mh > maxH) {
        mh = maxH;
        mw = mh * (srcW / srcH);
      }
      const [row, col] = (m.position || "bottom-center").split("-");
      const mx = col === "left" ? 12 : col === "center" ? (w - mw) / 2 : w - mw - 12;
      const my =
        row === "top"
          ? (110 / 1920) * h
          : row === "middle"
            ? ((190 + 1080) / 2 / 1920) * h - mh / 2
            : Math.min(
                wmY - mh - 4,
                Math.max(zoneTopBase, cardBottomPx ? cardBottomPx + 4 : zoneTopBase) +
                  Math.max(0, zoneBottomBase - Math.max(zoneTopBase, cardBottomPx ? cardBottomPx + 4 : zoneTopBase) - mh) / 2
              );
      const key = m.chroma === false ? null : info?.key || (m.chroma ? "0x00ff00" : null);
      if (mv && mv.readyState >= 2 && octx) {
        chromaDraw(ctx, off, octx, mv, key, mx, my, mw, mh);
      } else {
        const mImg = new Image();
        mImg.src = materialThumbUrl("memes", m.path);
        if (mImg.complete) ctx.drawImage(mImg, mx, my, mw, mh);
      }
    }

    const wmTxt = (project.watermark ?? defaultWatermark).trim();
    if (wmTxt) {
      ctx.font = "bold 9px sans-serif";
      ctx.textAlign = "center";
      const wmY = (1615 / 1920) * h + 9;
      ctx.strokeStyle = "rgba(0,0,0,0.35)";
      ctx.lineWidth = 2;
      ctx.strokeText(wmTxt, w / 2, wmY);
      ctx.fillStyle = "rgba(255,255,255,0.55)";
      ctx.fillText(wmTxt, w / 2, wmY);
    }

    for (const tx of project.texts) {
      const span = timeline.texts[tx.id];
      if (span && curT >= span.start && curT <= span.end && tx.text.trim()) {
        ctx.font = "bold 14px sans-serif";
        ctx.textAlign = "center";
        const ty = tx.position === "top" ? 36 : tx.position === "middle" ? h / 2 : h - 55;
        ctx.strokeStyle = "black";
        ctx.lineWidth = 3;
        ctx.strokeText(tx.text, w / 2, ty);
        ctx.fillStyle = "white";
        ctx.fillText(tx.text, w / 2, ty);
      }
    }
  }

  useEffect(() => {
    if (stageMode !== "live") return;
    syncMediaAt(t, playing);
    drawStage(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, timeline, t, playing, stageMode]);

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
  }, [playing, timeline, stageMode]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space") return;
      if ((e.target as HTMLElement)?.closest("input, textarea, select, button")) return;
      if (stageMode !== "live" || !project) return;
      e.preventDefault();
      setPlaying((p) => !p);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [stageMode, project]);

  if (!project || !timeline) {
    return (
      <Card>
        <CardContent className="py-12 text-center space-y-3">
          <div className="text-sm text-muted-foreground">Chưa có dự án nào đang mở</div>
          <Button size="sm" onClick={onBackToReview}>
            Mở Duyệt AI / Dự án
          </Button>
        </CardContent>
      </Card>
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
      await api.saveProject(project.id, project);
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
      await api.saveProject(project.id, project);
      const job = await api.renderVideo(project);
      onRenderStarted(job.id);
      toast.success("Đã gửi tác vụ xuất bản chính thức 1080p");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setRendering(false);
    }
  }

  function addMeme() {
    if (!project || !materials?.memes.length) return;
    const first = materials.memes[0];
    const segId = sel?.type === "seg" ? sel.id : project.segments[0]?.id || null;
    const item: MemeItem = {
      id: Math.random().toString(16).slice(2, 10),
      path: first.path,
      anchor: { seg: segId, offset: 0, edge: "end" },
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
    const first = materials.sfx[0];
    const segId = sel?.type === "seg" ? sel.id : project.segments[0]?.id || null;
    const item: SfxItem = {
      id: Math.random().toString(16).slice(2, 10),
      path: first.path,
      anchor: { seg: segId, offset: 0, edge: "end" },
      duration: null,
      volume: 0.3,
    };
    update({ ...project, sfx: [...project.sfx, item] });
    setSel({ type: "sfx", id: item.id });
  }

  function addText() {
    if (!project) return;
    const segId = sel?.type === "seg" ? sel.id : project.segments[0]?.id || null;
    const item: TextItem = {
      id: Math.random().toString(16).slice(2, 10),
      text: "Tiêu đề nổi bật",
      anchor: { seg: segId, offset: 0, edge: "start" },
      duration: 3,
      position: "top",
    };
    update({ ...project, texts: [...project.texts, item] });
    setSel({ type: "text", id: item.id });
  }

  async function handleUploadMeme(file: File | undefined) {
    if (!file) return;
    try {
      const res = await api.uploadMeme(file);
      toast.success(`Đã thêm ${res.path}`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  const selectedSeg: Segment | null =
    sel?.type === "seg" ? project.segments.find((s) => s.id === sel.id) || null : null;
  const selectedMeme: MemeItem | null =
    sel?.type === "meme" ? project.memes.find((m) => m.id === sel.id) || null : null;
  const selectedSfx: SfxItem | null =
    sel?.type === "sfx" ? project.sfx.find((x) => x.id === sel.id) || null : null;
  const selectedText: TextItem | null =
    sel?.type === "text" ? project.texts.find((x) => x.id === sel.id) || null : null;

  const totalWidth = Math.max(600, Math.ceil(timeline.total * pps));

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
          <Button size="sm" variant="outline" onClick={onBackToReview}>
            ← Duyệt AI
          </Button>

          <div className="ml-auto flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border text-xs cursor-pointer hover:bg-accent">
              <Upload className="h-3.5 w-3.5" /> Thêm meme
              <input
                type="file"
                accept="video/*,.gif"
                className="hidden"
                onChange={(e) => handleUploadMeme(e.target.files?.[0])}
              />
            </label>
            <Button size="sm" variant="outline" onClick={handlePreflight} disabled={checkingPreflight}>
              {checkingPreflight ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
              Preflight
            </Button>
            <Button size="sm" variant="outline" onClick={handleBuildPreviewMp4} disabled={buildingPreview}>
              {buildingPreview ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />}
              Dựng xem trước MP4
            </Button>
            <Button size="sm" onClick={handleRender} disabled={rendering}>
              {rendering ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Film className="h-3.5 w-3.5" />}
              Xuất video 1080p
            </Button>
          </div>
        </CardContent>
      </Card>

      {preflight && (
        <Card className={preflight.ok ? "border-emerald-300 dark:border-emerald-800" : "border-amber-300 dark:border-amber-800"}>
          <CardContent className="p-3 space-y-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={preflight.ok ? "success" : "warning"}>
                <CheckCircle2 className="h-3 w-3" />
                {preflight.ok ? "Preflight Đạt" : `${preflight.warnings.length} Cảnh báo`}
              </Badge>
              <Badge variant="outline">
                Tổng: {preflight.predicted_total_duration}s (TTS cuối: {preflight.last_tts_end_time}s)
              </Badge>
              <Badge variant={preflight.geometry.overlaps.length ? "destructive" : "success"}>
                Overlap: {preflight.geometry.overlaps.length}
              </Badge>
              <Badge variant="outline">
                Cảnh: {preflight.scenes.length} · Audio meme/SFX: {preflight.audio_peaks.length}
              </Badge>
            </div>
            {preflight.scenes.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {preflight.scenes.map((sc) => (
                  <Badge key={sc.scene_id} variant="outline" className="text-[11px] font-normal">
                    #{sc.index}: {sc.audio_owner_after_tts || "none"}
                    {sc.meme_start != null ? ` · meme@${sc.meme_start}s (tts@${sc.tts_end}s)` : ""}
                  </Badge>
                ))}
              </div>
            )}
            {preflight.warnings.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {preflight.warnings.map((w, idx) => (
                  <Badge key={idx} variant="warning">{w.message}</Badge>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-5">
          <CardContent className="p-4 flex flex-col items-center gap-3">
            <div className="flex w-full items-center justify-between gap-2">
              <div className="inline-flex rounded-lg bg-muted p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setStageMode("live")}
                  className={`px-2.5 py-1 rounded-md cursor-pointer font-medium ${
                    stageMode === "live" ? "bg-card text-foreground shadow-2xs" : "text-muted-foreground"
                  }`}
                >
                  <Eye className="inline h-3.5 w-3.5 mr-1" />
                  Xem trực tiếp
                </button>
                <button
                  type="button"
                  onClick={() => setStageMode("mp4")}
                  className={`px-2.5 py-1 rounded-md cursor-pointer font-medium ${
                    stageMode === "mp4" ? "bg-card text-foreground shadow-2xs" : "text-muted-foreground"
                  }`}
                >
                  <Zap className="inline h-3.5 w-3.5 mr-1" />
                  Pre-Export MP4
                </button>
              </div>
              {stageMode === "mp4" && previewDirty && previewUrl && (
                <Badge variant="warning">Cần dựng lại</Badge>
              )}
            </div>

            {stageMode === "live" ? (
              <>
                <canvas
                  ref={canvasRef}
                  width={270}
                  height={480}
                  className="rounded-xl border shadow-sm bg-zinc-900"
                />
                <div className="w-full flex items-center gap-2">
                  <Button size="icon" variant="outline" className="h-8 w-8" onClick={() => setPlaying((p) => !p)}>
                    {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                  </Button>
                  <input
                    type="range"
                    min={0}
                    max={timeline.total}
                    step={0.05}
                    value={t}
                    onChange={(e) => {
                      setPlaying(false);
                      setT(Number(e.target.value));
                    }}
                    className="flex-1 accent-rose-600"
                  />
                  <span className="text-xs font-mono text-muted-foreground w-24 text-right">
                    {fmtTime(t)} / {fmtTime(timeline.total)}
                  </span>
                </div>
              </>
            ) : previewUrl ? (
              <video
                key={previewUrl}
                src={previewUrl}
                controls
                autoPlay
                className="w-[270px] h-[480px] rounded-xl border bg-black object-contain"
              />
            ) : (
              <div className="w-[270px] h-[480px] rounded-xl border bg-muted/40 flex flex-col items-center justify-center gap-3 p-4 text-center">
                <div className="text-xs text-muted-foreground">Chưa dựng bản Pre-Export MP4</div>
                <Button size="sm" onClick={handleBuildPreviewMp4} disabled={buildingPreview}>
                  {buildingPreview ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
                  Dựng xem trước ngay
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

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
              <Button size="xs" variant="ghost" onClick={() => setSel(null)}>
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
                      update({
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
                      update({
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
                        update({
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
                          {v.id}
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
                        update({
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
                        update({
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
                        update({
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
                        update({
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
                      update({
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
                        update({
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
                        update({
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
                        update({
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
                        update({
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
                        update({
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
                        update({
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
                        update({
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
                        update({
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
                      update({ ...project, memes: project.memes.filter((m) => m.id !== selectedMeme.id) });
                      setSel(null);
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
                      update({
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
                        update({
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
                        update({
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
                        update({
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
                        update({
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
                      update({ ...project, sfx: project.sfx.filter((x) => x.id !== selectedSfx.id) });
                      setSel(null);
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
                      update({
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
                        update({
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
                        update({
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
                    update({ ...project, texts: project.texts.filter((x) => x.id !== selectedText.id) });
                    setSel(null);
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
                      onChange={(e) => update({ ...project, speed: Number(e.target.value) || 1.1 })}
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
                      onChange={(e) => update({ ...project, gap: Number(e.target.value) || 0.35 })}
                      className="h-8 text-xs mt-1"
                    />
                  </div>
                  <div>
                    <label className="text-muted-foreground">Theme thẻ</label>
                    <NativeSelect
                      value={project.theme}
                      onChange={(e) => update({ ...project, theme: e.target.value as "light" | "dark" })}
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
                        update({ ...project, background: { ...project.background, path: e.target.value } })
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
                        update({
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
                        update({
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
                        update({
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
                        update({
                          ...project,
                          music: [{ ...project.music[0], volume: Number(e.target.value) || 0 }],
                        });
                      }}
                      className="h-8 text-xs mt-1"
                    />
                  </div>
                </div>

                <div className="grid gap-2 sm:grid-cols-2 pt-1">
                  <label className="flex items-center justify-between rounded-md border px-3 py-2">
                    <span>Đợi meme xong mới qua thẻ sau</span>
                    <Switch
                      checked={project.wait_for_memes ?? true}
                      onCheckedChange={(v) => update({ ...project, wait_for_memes: v })}
                    />
                  </label>
                  <label className="flex items-center justify-between rounded-md border px-3 py-2">
                    <span>Ẩn thẻ khi meme chạy</span>
                    <Switch
                      checked={project.hide_card_during_meme ?? false}
                      onCheckedChange={(v) => update({ ...project, hide_card_during_meme: v })}
                    />
                  </label>
                  <label className="flex items-center justify-between rounded-md border px-3 py-2">
                    <span>Auto Audio Ducking</span>
                    <Switch
                      checked={project.auto_ducking ?? true}
                      onCheckedChange={(v) => update({ ...project, auto_ducking: v })}
                    />
                  </label>
                  <label className="flex items-center justify-between rounded-md border px-3 py-2">
                    <span>Tắt tiếng meme khi đang đọc</span>
                    <Switch
                      checked={project.mute_meme_audio_during_tts ?? true}
                      onCheckedChange={(v) => update({ ...project, mute_meme_audio_during_tts: v })}
                    />
                  </label>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardContent className="p-3 space-y-2">
          <div className="flex flex-wrap items-center gap-2 pb-2 border-b">
            <Button size="xs" variant="outline" onClick={addText}>
              <Plus className="h-3 w-3" /> Chữ
            </Button>
            <Button size="xs" variant="outline" onClick={addMeme}>
              <Plus className="h-3 w-3" /> Meme
            </Button>
            <Button size="xs" variant="outline" onClick={addSfx}>
              <Plus className="h-3 w-3" /> SFX
            </Button>
            <div className="ml-auto flex items-center gap-2 text-xs">
              <span className="text-muted-foreground">Thu phóng</span>
              <input
                type="range"
                min={14}
                max={72}
                value={pps}
                onChange={(e) => setPps(Number(e.target.value))}
                className="w-24 accent-rose-600"
              />
            </div>
          </div>

          <div className="flex text-xs">
            <div className="w-16 shrink-0 space-y-1.5 pt-5 text-muted-foreground font-medium">
              <div className="h-9 flex items-center">Thẻ</div>
              <div className="h-7 flex items-center">Meme</div>
              <div className="h-7 flex items-center">SFX</div>
              <div className="h-7 flex items-center">Chữ</div>
            </div>

            <div className="flex-1 overflow-x-auto pb-1">
              <div className="relative space-y-1.5" style={{ width: totalWidth }}>
                <div
                  className="h-4 border-b relative cursor-pointer select-none"
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const clickedT = Math.max(0, Math.min(timeline.total, (e.clientX - rect.left) / pps));
                    setPlaying(false);
                    setT(clickedT);
                  }}
                >
                  {Array.from({ length: Math.ceil(timeline.total / 5) + 1 }, (_, i) => i * 5).map((sec) => (
                    <span
                      key={sec}
                      className="absolute top-0 text-[10px] text-muted-foreground border-l pl-1"
                      style={{ left: sec * pps }}
                    >
                      {sec}s
                    </span>
                  ))}
                </div>

                <div className="relative h-9 rounded bg-muted/40">
                  {project.segments.map((s, i) => {
                    const sp = timeline.segMap[s.id];
                    if (!sp) return null;
                    const left = sp.start * pps;
                    const readW = Math.max(8, (sp.readEnd - sp.start) * pps);
                    const totalW = Math.max(readW, (sp.end - sp.start) * pps);
                    const waitW = Math.max(0, totalW - readW);
                    const active = sel?.type === "seg" && sel.id === s.id;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                          setSel({ type: "seg", id: s.id });
                          setT(sp.start);
                        }}
                        className={`absolute top-0.5 h-8 rounded border overflow-hidden text-left flex cursor-pointer ${
                          active ? "border-primary ring-1 ring-primary" : "border-border"
                        }`}
                        style={{ left, width: totalW }}
                        title={`#${i + 1} @${s.username} (${(sp.end - sp.start).toFixed(1)}s)`}
                      >
                        <div className="h-full bg-card px-1.5 py-0.5 truncate text-[11px] font-medium flex-1" style={{ width: readW }}>
                          #{i + 1} @{s.username}
                        </div>
                        {waitW > 2 && (
                          <div
                            className="h-full bg-amber-400/25 border-l border-amber-400/50 shrink-0"
                            style={{ width: waitW }}
                            title="Chờ meme"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="relative h-7 rounded bg-muted/30">
                  {project.memes.map((m) => {
                    const sp = timeline.memes[m.id];
                    if (!sp) return null;
                    const active = sel?.type === "meme" && sel.id === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setSel({ type: "meme", id: m.id });
                          setT(sp.start);
                        }}
                        className={`absolute top-0.5 h-6 rounded border px-1.5 truncate text-[11px] cursor-pointer ${
                          active
                            ? "border-primary bg-primary/15 text-foreground"
                            : "bg-emerald-500/15 border-emerald-500/30 hover:bg-emerald-500/25"
                        }`}
                        style={{ left: sp.start * pps, width: Math.max(24, (sp.end - sp.start) * pps) }}
                      >
                        {m.path.split("/").pop()}
                      </button>
                    );
                  })}
                </div>

                <div className="relative h-7 rounded bg-muted/30">
                  {project.sfx.map((x) => {
                    const sp = timeline.sfx[x.id];
                    if (!sp) return null;
                    const active = sel?.type === "sfx" && sel.id === x.id;
                    return (
                      <button
                        key={x.id}
                        type="button"
                        onClick={() => {
                          setSel({ type: "sfx", id: x.id });
                          setT(sp.start);
                        }}
                        className={`absolute top-0.5 h-6 rounded border px-1.5 truncate text-[11px] cursor-pointer ${
                          active
                            ? "border-primary bg-primary/15 text-foreground"
                            : "bg-sky-500/15 border-sky-500/30 hover:bg-sky-500/25"
                        }`}
                        style={{ left: sp.start * pps, width: Math.max(24, (sp.end - sp.start) * pps) }}
                      >
                        {x.path.split("/").pop()?.split("__")[0]}
                      </button>
                    );
                  })}
                </div>

                <div className="relative h-7 rounded bg-muted/30">
                  {project.texts.map((x) => {
                    const sp = timeline.texts[x.id];
                    if (!sp) return null;
                    const active = sel?.type === "text" && sel.id === x.id;
                    return (
                      <button
                        key={x.id}
                        type="button"
                        onClick={() => {
                          setSel({ type: "text", id: x.id });
                          setT(sp.start);
                        }}
                        className={`absolute top-0.5 h-6 rounded border px-1.5 truncate text-[11px] cursor-pointer ${
                          active
                            ? "border-primary bg-primary/15 text-foreground"
                            : "bg-purple-500/15 border-purple-500/30 hover:bg-purple-500/25"
                        }`}
                        style={{ left: sp.start * pps, width: Math.max(24, (sp.end - sp.start) * pps) }}
                      >
                        {x.text}
                      </button>
                    );
                  })}
                </div>

                <div
                  className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-primary z-10"
                  style={{ left: t * pps }}
                />
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
