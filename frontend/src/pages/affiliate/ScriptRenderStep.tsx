import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Eye,
  Film,
  Loader2,
  Merge,
  Plus,
  Redo2,
  Save,
  Scissors,
  ShieldAlert,
  Sparkles,
  Trash2,
  Undo2,
} from "lucide-react";
import { toast } from "sonner";
import { DirectorOptionsBar } from "@/components/shared/DirectorOptionsBar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useDebouncedSave } from "@/hooks/useDebouncedCallback";
import { useUndoStack } from "@/hooks/useUndoStack";
import { api, materialFileUrl } from "@/lib/api";
import type {
  AffiliateDraftSummary,
  AffiliateSceneDraft,
  AffiliateVaultItem,
  DirectorOptions,
  MaterialsBundle,
  SfxAsset,
  VoiceInfo,
} from "@/types";
import { AffiliateInspector } from "./AffiliateInspector";
import { AffiliatePhonePreview } from "./AffiliatePhonePreview";
import { AffiliateTimeline, type SceneSpan } from "./AffiliateTimeline";

type LayoutPreset = "visual_subtitle" | "top_compact" | "center" | "bottom_compact";

interface ScriptRenderStepProps {
  draftSummary: AffiliateDraftSummary | null;
  reviewImages: AffiliateVaultItem[];
  music: MaterialsBundle["music"];
  sfxAssets: SfxAsset[];
  extraNote: string;
  onExtraNoteChange: (v: string) => void;
  directorOpts: DirectorOptions;
  onDirectorOptsChange: (v: DirectorOptions) => void;
  onOpenPromptLibrary?: () => void;
  directing: boolean;
  savingDraft: boolean;
  preset: LayoutPreset;
  onPresetChange: (p: LayoutPreset) => void;
  voices: VoiceInfo[];
  voice: string;
  defaultVoice: string;
  defaultWatermark?: string;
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

function countWords(text: string): number {
  return (text || "").trim().split(/\s+/).filter(Boolean).length;
}

function makeSceneId(): string {
  return `sc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function makeBlankScene(): AffiliateSceneDraft {
  return {
    id: makeSceneId(),
    beat: "fact",
    label: "Điểm nổi bật",
    display_text: "Nội dung phụ đề ngắn gọn...",
    tts_text: "Nội dung phụ đề ngắn gọn.",
    voice_role: "narrator",
    voice_override: null,
    meme_id: null,
    meme_trigger: "after_tts",
    sfx_id: null,
    image_rel_path: null,
    zoom_end: 1.08,
    blur_bg: true,
    fg_width_frac: 0.8,
  };
}

function splitTextInHalf(text: string): [string, string] {
  const clean = (text || "").trim();
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length < 4) return [clean, clean];
  // Prefer splitting near sentence/comma boundary around the midpoint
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
  if (bestIdx > 0) {
    return [clean.slice(0, bestIdx).trim(), clean.slice(bestIdx).trim()];
  }
  const mid = Math.ceil(words.length / 2);
  return [words.slice(0, mid).join(" "), words.slice(mid).join(" ")];
}

export function ScriptRenderStep({
  draftSummary,
  reviewImages,
  music,
  sfxAssets,
  extraNote,
  onExtraNoteChange,
  directorOpts,
  onDirectorOptsChange,
  onOpenPromptLibrary,
  directing,
  savingDraft,
  preset,
  onPresetChange,
  voices,
  voice,
  defaultVoice,
  defaultWatermark = "",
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
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [ttsCache, setTtsCache] = useState<Record<string, { url: string; dur: number }>>({});
  const [testingTts, setTestingTts] = useState(false);
  const [preflightInfo, setPreflightInfo] = useState<string | null>(null);

  const undoStack = useUndoStack<AffiliateDraftSummary["draft"]>();
  const { saveState, scheduleSave, flushSave } = useDebouncedSave<AffiliateDraftSummary["draft"]>(
    (d) => api.affSaveDraft(d.product_id, d),
    900
  );

  const bgmAudioRef = useRef<HTMLAudioElement | null>(null);
  const voiceAudioRef = useRef<HTMLAudioElement | null>(null);
  const auditionAudioRef = useRef<HTMLAudioElement | null>(null);
  const lastPlayedSceneRef = useRef<string | null>(null);

  const draft = draftSummary?.draft;
  const scenes = draft?.scenes || [];
  const speed = draft?.speed ?? 1.06;
  const gap = draft?.gap ?? 0.25;
  const bgmVolume = draft?.bgm_volume ?? 0.16;
  const sfxVolume = draft?.sfx_volume ?? 0.28;

  // Reset undo history when switching products
  useEffect(() => {
    undoStack.clear();
    setActiveSceneIdx(0);
    setPlaying(false);
    setCurrentTime(0);
    setPreflightInfo(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft?.product_id]);

  // Compute exact/estimated timeline spans
  const { spans, totalDuration } = useMemo(() => {
    let cursor = 0;
    const out: SceneSpan[] = [];
    scenes.forEach((sc, idx) => {
      const effectiveVoice = (sc.voice_override || "").trim() || voice || defaultVoice;
      const cacheKey = `${effectiveVoice}::${(sc.tts_text || sc.display_text).trim()}`;
      const hit = ttsCache[cacheKey];
      const rawDur = hit
        ? hit.dur / Math.max(0.85, speed)
        : Math.max(1.8, countWords(sc.tts_text || sc.display_text) / (3.0 * Math.max(0.85, speed)) + 0.3);
      const dur = Math.round((rawDur + gap) * 100) / 100;
      out.push({
        scene: sc,
        index: idx,
        start: cursor,
        end: cursor + dur,
        duration: dur,
        isRealTts: !!hit,
      });
      cursor += dur;
    });
    return { spans: out, totalDuration: Math.max(1, Math.round(cursor * 100) / 100) };
  }, [scenes, ttsCache, voice, defaultVoice, speed, gap]);

  const safeIdx = Math.max(0, Math.min(scenes.length - 1, activeSceneIdx));
  const activeScene = scenes[safeIdx];
  const activeSpan = spans[safeIdx];
  const sceneProgress =
    activeSpan && activeSpan.duration > 0
      ? Math.max(0, Math.min(1, (currentTime - activeSpan.start) / activeSpan.duration))
      : 0;

  const hasBgReady = approvedCount > 0 || reviewImages.length > 0;
  const canRender = hasBgReady && priceToday.trim().length > 0 && !!draftSummary;
  const liveWordCount = scenes.reduce((acc, sc) => acc + countWords(sc.tts_text || sc.display_text), 0);

  // Stop all playback audio cleanly
  const stopAudio = useCallback(() => {
    bgmAudioRef.current?.pause();
    voiceAudioRef.current?.pause();
    auditionAudioRef.current?.pause();
    lastPlayedSceneRef.current = null;
  }, []);

  // Refs for smooth stutter-free Storyboard playback even when TTS loads mid-play
  const spansRef = useRef(spans);
  spansRef.current = spans;
  const totalDurationRef = useRef(totalDuration);
  totalDurationRef.current = totalDuration;
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;
  const ttsCacheRef = useRef(ttsCache);
  ttsCacheRef.current = ttsCache;
  const sfxAssetsRef = useRef(sfxAssets);
  sfxAssetsRef.current = sfxAssets;
  const sfxVolumeRef = useRef(sfxVolume);
  sfxVolumeRef.current = sfxVolume;
  const speedRef = useRef(speed);
  speedRef.current = speed;
  const voiceRef = useRef(voice);
  voiceRef.current = voice;
  const defaultVoiceRef = useRef(defaultVoice);
  defaultVoiceRef.current = defaultVoice;
  const playClockRef = useRef<{ wall0: number; t0: number }>({ wall0: 0, t0: 0 });

  useEffect(() => () => stopAudio(), [stopAudio]);

  // Unified edit mutator with Undo history + Auto-Save
  const commitDraft = useCallback(
    (next: AffiliateDraftSummary["draft"], recordUndo = true) => {
      if (recordUndo && draft) undoStack.push(draft);
      setPreflightInfo(null);
      onUpdateDraft(next);
      scheduleSave(next);
    },
    [draft, onUpdateDraft, scheduleSave, undoStack]
  );

  const handleUndo = useCallback(() => {
    if (!draft) return;
    const prev = undoStack.undo(draft);
    if (!prev) return;
    onUpdateDraft(prev);
    scheduleSave(prev);
    toast.info("Đã hoàn tác");
  }, [draft, onUpdateDraft, scheduleSave, undoStack]);

  const handleRedo = useCallback(() => {
    if (!draft) return;
    const next = undoStack.redo(draft);
    if (!next) return;
    onUpdateDraft(next);
    scheduleSave(next);
    toast.info("Đã làm lại");
  }, [draft, onUpdateDraft, scheduleSave, undoStack]);

  const updateScene = useCallback(
    (sceneId: string, patch: Partial<AffiliateSceneDraft>) => {
      if (!draft) return;
      const nextScenes = draft.scenes.map((x) => (x.id === sceneId ? { ...x, ...patch } : x));
      commitDraft({ ...draft, scenes: nextScenes });
    },
    [commitDraft, draft]
  );

  const handleAddScene = () => {
    if (!draft) return;
    const next = [...scenes];
    const insertAt = Math.min(scenes.length, safeIdx + 1);
    next.splice(insertAt, 0, makeBlankScene());
    commitDraft({ ...draft, scenes: next });
    setActiveSceneIdx(insertAt);
  };

  const handleSplitScene = () => {
    if (!draft || !activeScene) return;
    const [d1, d2] = splitTextInHalf(activeScene.display_text);
    const [t1, t2] = splitTextInHalf(activeScene.tts_text || activeScene.display_text);
    const first: AffiliateSceneDraft = { ...activeScene, display_text: d1, tts_text: t1 };
    const second: AffiliateSceneDraft = {
      ...activeScene,
      id: makeSceneId(),
      beat: activeScene.beat === "cta" ? "cta" : "fact",
      display_text: d2,
      tts_text: t2,
      sfx_id: null,
    };
    const next = [...scenes];
    next.splice(safeIdx, 1, first, second);
    commitDraft({ ...draft, scenes: next });
    setActiveSceneIdx(safeIdx + 1);
    toast.success("Đã tách cảnh thành 2 phần");
  };

  const handleMergeNext = () => {
    if (!draft || safeIdx >= scenes.length - 1) return;
    const cur = scenes[safeIdx];
    const nxt = scenes[safeIdx + 1];
    const merged: AffiliateSceneDraft = {
      ...cur,
      beat: nxt.beat === "cta" ? "cta" : cur.beat,
      display_text: `${cur.display_text.trim()} ${nxt.display_text.trim()}`.trim(),
      tts_text: `${(cur.tts_text || cur.display_text).trim()} ${(nxt.tts_text || nxt.display_text).trim()}`.trim(),
    };
    const next = [...scenes];
    next.splice(safeIdx, 2, merged);
    commitDraft({ ...draft, scenes: next });
    toast.success("Đã gộp với cảnh kế tiếp");
  };

  const handleDuplicate = () => {
    if (!draft || !activeScene) return;
    const dup: AffiliateSceneDraft = { ...activeScene, id: makeSceneId() };
    const next = [...scenes];
    next.splice(safeIdx + 1, 0, dup);
    commitDraft({ ...draft, scenes: next });
    setActiveSceneIdx(safeIdx + 1);
  };

  const handleMove = (dir: -1 | 1) => {
    if (!draft) return;
    const target = safeIdx + dir;
    if (target < 0 || target >= scenes.length) return;
    const next = [...scenes];
    [next[safeIdx], next[target]] = [next[target], next[safeIdx]];
    commitDraft({ ...draft, scenes: next });
    setActiveSceneIdx(target);
  };

  const handleDelete = () => {
    if (!draft || scenes.length <= 1) return;
    const next = scenes.filter((_, i) => i !== safeIdx);
    commitDraft({ ...draft, scenes: next });
    setActiveSceneIdx(Math.min(safeIdx, next.length - 1));
  };

  // Play single audio URL (BGM/SFX audition)
  const playAudioUrl = useCallback((url: string, volume = 0.5) => {
    auditionAudioRef.current?.pause();
    const audio = new Audio(url);
    audio.volume = Math.max(0, Math.min(1, volume));
    auditionAudioRef.current = audio;
    audio.play().catch(() => {});
  }, []);

  // Synthesize & cache TTS for a single scene
  const fetchSceneTts = useCallback(
    async (sc: AffiliateSceneDraft) => {
      const text = (sc.tts_text || sc.display_text || "").trim();
      if (!text) return null;
      const effectiveVoice = (sc.voice_override || "").trim() || voice || defaultVoice;
      const key = `${effectiveVoice}::${text}`;
      if (ttsCache[key]) return ttsCache[key];
      const res = await api.tts({
        text,
        voice: effectiveVoice,
        precision: "fp32",
        normalize: false,
      });
      const entry = { url: res.url, dur: res.duration };
      setTtsCache((prev) => ({ ...prev, [key]: entry }));
      return entry;
    },
    [defaultVoice, ttsCache, voice]
  );

  const handlePlaySceneTts = async (sc: AffiliateSceneDraft) => {
    setTestingTts(true);
    try {
      const entry = await fetchSceneTts(sc);
      if (!entry) return;
      auditionAudioRef.current?.pause();
      const audio = new Audio(entry.url);
      audio.playbackRate = Math.max(0.75, Math.min(1.5, speed));
      auditionAudioRef.current = audio;
      await audio.play();
    } catch (e) {
      toast.error(`Lỗi phát TTS: ${(e as Error).message}`);
    } finally {
      setTestingTts(false);
    }
  };

  // Storyboard Playback clock (ref-driven so TTS arrival or slider scrubs never glitch)
  useEffect(() => {
    if (!playing) {
      stopAudio();
      return;
    }

    auditionAudioRef.current?.pause();
    if (draft?.bgm_path && bgmVolume > 0) {
      const bgm = bgmAudioRef.current ?? new Audio();
      const wantedSrc = materialFileUrl("music", draft.bgm_path);
      if (!bgm.src.endsWith(wantedSrc)) {
        bgm.src = wantedSrc;
      }
      bgm.loop = true;
      bgm.volume = Math.max(0, Math.min(1, bgmVolume));
      bgmAudioRef.current = bgm;
      bgm.play().catch(() => {});
    }

    playClockRef.current = {
      wall0: performance.now(),
      t0: currentTimeRef.current >= totalDurationRef.current - 0.1 ? 0 : currentTimeRef.current,
    };
    let rafId = 0;

    const tick = (now: number) => {
      const total = totalDurationRef.current;
      const liveSpans = spansRef.current;
      const nextT = playClockRef.current.t0 + (now - playClockRef.current.wall0) / 1000;
      if (nextT >= total) {
        setCurrentTime(0);
        setActiveSceneIdx(0);
        setPlaying(false);
        return;
      }
      setCurrentTime(nextT);
      const sp = liveSpans.find((s) => nextT >= s.start && nextT < s.end) || liveSpans[liveSpans.length - 1];
      if (sp) {
        setActiveSceneIdx(sp.index);
        if (lastPlayedSceneRef.current !== sp.scene.id) {
          lastPlayedSceneRef.current = sp.scene.id;
          if (sp.scene.sfx_id && sfxVolumeRef.current > 0) {
            const s = sfxAssetsRef.current.find((x) => x.id === sp.scene.sfx_id);
            if (s) {
              const sfxAudio = new Audio(materialFileUrl("sfx", s.file_path));
              sfxAudio.volume = Math.max(0, Math.min(1, sfxVolumeRef.current));
              sfxAudio.play().catch(() => {});
            }
          }
          const effectiveVoice = (sp.scene.voice_override || "").trim() || voiceRef.current || defaultVoiceRef.current;
          const key = `${effectiveVoice}::${(sp.scene.tts_text || sp.scene.display_text).trim()}`;
          const cached = ttsCacheRef.current[key];
          if (cached) {
            voiceAudioRef.current?.pause();
            const va = new Audio(cached.url);
            va.playbackRate = Math.max(0.75, Math.min(1.5, speedRef.current));
            voiceAudioRef.current = va;
            va.play().catch(() => {});
          } else {
            fetchSceneTts(sp.scene).catch(() => {});
          }
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);

  // Keep constant BGM volume live when dragging slider during playback
  useEffect(() => {
    if (bgmAudioRef.current) {
      bgmAudioRef.current.volume = Math.max(0, Math.min(1, bgmVolume));
    }
  }, [bgmVolume]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT");
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !e.shiftKey) {
        if (!typing) {
          e.preventDefault();
          handleUndo();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "y" || (e.key.toLowerCase() === "z" && e.shiftKey))) {
        if (!typing) {
          e.preventDefault();
          handleRedo();
        }
        return;
      }
      if (typing) return;
      if (e.code === "Space") {
        e.preventDefault();
        setPlaying((p) => !p);
      } else if (e.key === "ArrowLeft") {
        setActiveSceneIdx((i) => {
          const ni = Math.max(0, i - 1);
          if (spans[ni]) setCurrentTime(spans[ni].start);
          return ni;
        });
      } else if (e.key === "ArrowRight") {
        setActiveSceneIdx((i) => {
          const ni = Math.min(scenes.length - 1, i + 1);
          if (spans[ni]) setCurrentTime(spans[ni].start);
          return ni;
        });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleRedo, handleUndo, scenes.length, spans]);

  const handlePreflight = async () => {
    if (!draft) return;
    try {
      await flushSave({ ...draft, confirmed_price_today: priceToday });
      const rep = await api.affPreflight(draft.product_id, preset, voice || undefined);
      const warnCount = rep.warnings?.length ?? 0;
      const overlapCount = rep.geometry?.overlaps?.length ?? 0;
      setPreflightInfo(
        `Dự kiến ${rep.predicted_total_duration.toFixed(1)}s · ${overlapCount} overlap · ${warnCount} cảnh báo.`
      );
      if (warnCount === 0 && overlapCount === 0) toast.success("Preflight hoàn hảo, sẵn sàng xuất video!");
      else toast.warning(`Preflight có ${warnCount} cảnh báo / ${overlapCount} overlap.`);
    } catch (e) {
      toast.error(`Lỗi Preflight: ${(e as Error).message}`);
    }
  };

  return (
    <div className="space-y-3">
      {/* Studio Top Bar */}
      <Card>
        <CardContent className="p-2.5 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 pr-2 border-r">
              <Button
                size="sm"
                variant="ghost"
                className="h-8 w-8 p-0"
                disabled={!undoStack.canUndo}
                onClick={handleUndo}
                title="Hoàn tác (Ctrl+Z)"
              >
                <Undo2 className="h-4 w-4" />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-8 w-8 p-0"
                disabled={!undoStack.canRedo}
                onClick={handleRedo}
                title="Làm lại (Ctrl+Y)"
              >
                <Redo2 className="h-4 w-4" />
              </Button>
            </div>

            <Input
              value={extraNote}
              onChange={(e) => onExtraNoteChange(e.target.value)}
              placeholder="Yêu cầu thêm cho AI Fusion (tùy chọn)..."
              className="h-8 flex-1 min-w-[180px] text-xs"
            />
            <Button size="sm" variant="secondary" onClick={onDirect} disabled={directing}>
              {directing ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : <Sparkles className="h-3.5 w-3.5 mr-1" />}
              AI Tạo kịch bản
            </Button>

            {draft && (
              <>
                <span className="text-[11px] text-muted-foreground flex items-center gap-1 px-1">
                  {saveState === "saving" ? (
                    <>
                      <Loader2 className="h-3 w-3 animate-spin" /> Đang lưu...
                    </>
                  ) : saveState === "error" ? (
                    <span className="text-destructive">Lỗi tự lưu</span>
                  ) : (
                    <>
                      <Check className="h-3 w-3 text-emerald-500" /> Đã lưu
                    </>
                  )}
                </span>
                <Button size="sm" variant="outline" onClick={() => onSaveDraft(draft)} disabled={savingDraft}>
                  <Save className="h-3.5 w-3.5 mr-1" /> Lưu
                </Button>
                <Button size="sm" variant="outline" disabled={!canRender || previewing} onClick={onPreview}>
                  {previewing ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : <Eye className="h-3.5 w-3.5 mr-1" />}
                  Preview
                </Button>
                <Button size="sm" disabled={!canRender || rendering} onClick={onRender}>
                  {rendering ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : <Film className="h-3.5 w-3.5 mr-1" />}
                  Xuất MP4
                </Button>
              </>
            )}
          </div>
          <div className="pt-2 border-t flex flex-wrap items-center gap-2">
            <DirectorOptionsBar
              value={directorOpts}
              onChange={onDirectorOptsChange}
              compact
              onOpenPromptLibrary={onOpenPromptLibrary}
            />
          </div>
        </CardContent>
      </Card>

      {/* Warnings / TikTok Shop risky claims */}
      {draftSummary && (draftSummary.risky_claims.length > 0 || draftSummary.warnings.length > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          {draftSummary.risky_claims.length > 0 && (
            <Card className="border-amber-500/60 bg-amber-50/40 dark:bg-amber-950/20">
              <CardContent className="p-2.5 space-y-1 text-[11px]">
                <div className="font-medium flex items-center gap-1.5 text-amber-700 dark:text-amber-300">
                  <ShieldAlert className="h-3.5 w-3.5" /> Từ khóa rủi ro TikTok Shop:
                </div>
                {draftSummary.risky_claims.map((h, i) => (
                  <div key={i}>
                    • Cảnh #{h.scene_index}: "<strong>{h.matched_phrase}</strong>" → {h.suggestion}
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
          {draftSummary.warnings.length > 0 && (
            <Card className="border-destructive/40">
              <CardContent className="p-2.5 space-y-1 text-[11px]">
                {draftSummary.warnings.map((w, i) => (
                  <div key={i} className="flex items-center gap-1.5 text-destructive">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> {w.message}
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* Main 3-Pane Editor Studio */}
      {draftSummary && draft && (
        <>
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 items-start">
            {/* PANE 1: Storyboard List */}
            <div className="xl:col-span-3 rounded-xl border bg-card p-2.5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold">Cảnh ({scenes.length})</span>
                <Badge variant="outline" className="text-[10px]">
                  {liveWordCount} từ · {totalDuration.toFixed(1)}s
                </Badge>
              </div>

              {/* Compact edit actions */}
              <div className="flex flex-wrap gap-1">
                <Button size="sm" variant="outline" className="h-7 px-2 text-[10px]" onClick={handleAddScene} title="Thêm cảnh">
                  <Plus className="h-3 w-3 mr-0.5" /> Thêm
                </Button>
                <Button size="sm" variant="outline" className="h-7 px-2 text-[10px]" onClick={handleSplitScene} title="Tách đôi cảnh đang chọn">
                  <Scissors className="h-3 w-3 mr-0.5" /> Tách
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 px-2 text-[10px]"
                  disabled={safeIdx >= scenes.length - 1}
                  onClick={handleMergeNext}
                  title="Gộp với cảnh sau"
                >
                  <Merge className="h-3 w-3 mr-0.5" /> Gộp
                </Button>
                <Button size="sm" variant="ghost" className="h-7 w-7 p-0" disabled={safeIdx === 0} onClick={() => handleMove(-1)} title="Lên">
                  <ArrowUp className="h-3 w-3" />
                </Button>
                <Button size="sm" variant="ghost" className="h-7 w-7 p-0" disabled={safeIdx >= scenes.length - 1} onClick={() => handleMove(1)} title="Xuống">
                  <ArrowDown className="h-3 w-3" />
                </Button>
                <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={handleDuplicate} title="Nhân đôi">
                  <Copy className="h-3 w-3" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 w-7 p-0 text-destructive"
                  disabled={scenes.length <= 1}
                  onClick={handleDelete}
                  title="Xóa cảnh"
                >
                  <Trash2 className="h-3 w-3" />
                </Button>
              </div>

              <div className="space-y-1.5 max-h-[540px] overflow-y-auto pr-0.5">
                {spans.map((sp) => {
                  const selected = sp.index === safeIdx;
                  const thumb = sp.scene.image_rel_path
                    ? reviewImages.find((img) => img.file_rel_path === sp.scene.image_rel_path)?.file_url
                    : reviewImages.length > 0
                    ? reviewImages[sp.index % reviewImages.length]?.file_url
                    : undefined;
                  return (
                    <button
                      key={sp.scene.id}
                      type="button"
                      onClick={() => {
                        setActiveSceneIdx(sp.index);
                        setCurrentTime(sp.start);
                      }}
                      className={`w-full text-left rounded-lg border p-2 flex gap-2 items-start transition ${
                        selected
                          ? "border-primary bg-primary/5 ring-1 ring-primary"
                          : "border-border hover:border-muted-foreground/50"
                      }`}
                    >
                      {thumb ? (
                        <img src={thumb} alt="" className="h-11 w-9 rounded object-cover border shrink-0 bg-muted" />
                      ) : (
                        <div className="h-11 w-9 rounded border bg-muted shrink-0 flex items-center justify-center text-[9px] text-muted-foreground">
                          #{sp.index + 1}
                        </div>
                      )}
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center justify-between gap-1 text-[10px]">
                          <span className="font-semibold">
                            #{sp.index + 1} · {sp.scene.beat}
                          </span>
                          <span className={`tabular-nums ${sp.isRealTts ? "text-emerald-600 font-medium" : "text-muted-foreground"}`}>
                            {sp.duration.toFixed(1)}s
                          </span>
                        </div>
                        <p className="text-[11px] leading-snug line-clamp-2 text-foreground/90">
                          {sp.scene.display_text}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* PANE 2: Live 9:16 Stage */}
            <div className="xl:col-span-4 rounded-xl border bg-card p-3">
              <div className="max-w-[285px] mx-auto">
                <AffiliatePhonePreview
                  scenes={scenes}
                  activeSceneIndex={safeIdx}
                  sceneProgress={sceneProgress}
                  onSelectScene={(idx) => {
                    setActiveSceneIdx(idx);
                    if (spans[idx]) setCurrentTime(spans[idx].start);
                  }}
                  playing={playing}
                  onTogglePlay={() => setPlaying((p) => !p)}
                  currentTime={currentTime}
                  totalDuration={totalDuration}
                  ctaText={draft.cta_text}
                  ctaBgColor={draft.cta_bg_color}
                  ctaTextColor={draft.cta_text_color}
                  ctaPosition={draft.cta_position}
                  ctaYPct={draft.cta_y_pct}
                  subtitleStyle={draft.subtitle_style}
                  extraTexts={draft.extra_texts}
                  watermark={draft.watermark_override ?? defaultWatermark}
                  priceToday={priceToday}
                  reviewImages={reviewImages}
                  preset={preset}
                  previewUrl={previewUrl}
                  productName={draft.product_name}
                />
              </div>
              <div className="mt-2 text-center text-[10px] text-muted-foreground">
                Phím tắt: <strong>Space</strong> phát/dừng · <strong>←/→</strong> chuyển cảnh · <strong>Ctrl+Z/Y</strong> hoàn tác
              </div>
            </div>

            {/* PANE 3: 4-Tab Studio Inspector */}
            <div className="xl:col-span-5">
              <AffiliateInspector
                draft={draft}
                activeScene={activeScene}
                activeSceneIndex={safeIdx}
                reviewImages={reviewImages}
                music={music}
                sfxAssets={sfxAssets}
                voices={voices}
                voice={voice}
                defaultVoice={defaultVoice}
                preset={preset}
                approvedCount={approvedCount}
                priceToday={priceToday}
                canRender={canRender}
                previewing={previewing}
                rendering={rendering}
                testingTts={testingTts}
                preflightInfo={preflightInfo}
                onUpdateDraft={(next) => commitDraft(next)}
                onUpdateScene={updateScene}
                onVoiceChange={onVoiceChange}
                onPresetChange={onPresetChange}
                onPlaySceneTts={handlePlaySceneTts}
                onPlayAudioUrl={playAudioUrl}
                onPreflight={handlePreflight}
                onPreview={onPreview}
                onRender={onRender}
              />
            </div>
          </div>

          {/* BOTTOM: Multi-Track Visual Timeline */}
          <AffiliateTimeline
            spans={spans}
            totalDuration={totalDuration}
            currentTime={currentTime}
            activeSceneIndex={safeIdx}
            bgmPath={draft.bgm_path}
            bgmVolume={bgmVolume}
            onSeek={(t) => {
              setCurrentTime(t);
              playClockRef.current = { wall0: performance.now(), t0: t };
              lastPlayedSceneRef.current = null;
              const sp = spans.find((s) => t >= s.start && t < s.end) || spans[spans.length - 1];
              if (sp) setActiveSceneIdx(sp.index);
            }}
            onSelectScene={(idx) => {
              setActiveSceneIdx(idx);
              if (spans[idx]) {
                setCurrentTime(spans[idx].start);
                playClockRef.current = { wall0: performance.now(), t0: spans[idx].start };
                lastPlayedSceneRef.current = null;
              }
            }}
          />
        </>
      )}
    </div>
  );
}
