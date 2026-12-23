import { useRef } from "react";
import { Music, Subtitles, Video, Volume2 } from "lucide-react";
import type { AffiliateSceneDraft } from "@/types";

export interface SceneSpan {
  scene: AffiliateSceneDraft;
  index: number;
  start: number;
  end: number;
  duration: number;
  isRealTts: boolean;
}

interface AffiliateTimelineProps {
  spans: SceneSpan[];
  totalDuration: number;
  currentTime: number;
  activeSceneIndex: number;
  bgmPath?: string | null;
  bgmVolume: number;
  onSeek: (timeSec: number) => void;
  onSelectScene: (idx: number) => void;
}

const BEAT_COLORS: Record<AffiliateSceneDraft["beat"], string> = {
  hook: "bg-rose-600/85 hover:bg-rose-500 border-rose-300/60",
  context: "bg-sky-600/85 hover:bg-sky-500 border-sky-300/60",
  fact: "bg-emerald-600/85 hover:bg-emerald-500 border-emerald-300/60",
  con: "bg-orange-600/85 hover:bg-orange-500 border-orange-300/60",
  cta: "bg-amber-500/90 hover:bg-amber-400 border-amber-200/80 text-zinc-950",
};

function fmtMark(s: number): string {
  const sec = Math.max(0, Math.round(s));
  const m = Math.floor(sec / 60);
  return `${m}:${(sec % 60).toString().padStart(2, "0")}`;
}

export function AffiliateTimeline({
  spans,
  totalDuration,
  currentTime,
  activeSceneIndex,
  bgmPath,
  bgmVolume,
  onSeek,
  onSelectScene,
}: AffiliateTimelineProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const safeTotal = Math.max(1, totalDuration);
  const playheadPct = Math.max(0, Math.min(100, (currentTime / safeTotal) * 100));

  const lastCtaIdx = (() => {
    for (let i = spans.length - 1; i >= 0; i--) {
      if (spans[i].scene.beat === "cta") return i;
    }
    return spans.length - 1;
  })();

  const seekFromClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    onSeek(frac * safeTotal);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    seekFromClientX(e.clientX);
    const onMove = (ev: PointerEvent) => seekFromClientX(ev.clientX);
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const ticks: number[] = [];
  const step = safeTotal > 45 ? 10 : safeTotal > 20 ? 5 : 3;
  for (let t = 0; t <= safeTotal; t += step) ticks.push(t);

  return (
    <div className="rounded-xl border bg-card p-2.5 select-none">
      <div className="grid grid-cols-[96px_1fr] gap-2">
        {/* Track labels */}
        <div className="flex flex-col text-[10px] text-muted-foreground font-medium">
          <div className="h-5 flex items-center">Timeline</div>
          <div className="h-9 flex items-center gap-1">
            <Video className="h-3 w-3" /> Cảnh
          </div>
          <div className="h-7 flex items-center gap-1">
            <Subtitles className="h-3 w-3" /> Phụ đề / CTA
          </div>
          <div className="h-7 flex items-center gap-1">
            <Music className="h-3 w-3" /> Âm thanh
          </div>
        </div>

        {/* Interactive tracks area */}
        <div ref={trackRef} onPointerDown={handlePointerDown} className="relative cursor-pointer overflow-hidden">
          {/* Ruler */}
          <div className="relative h-5 border-b border-border/70 text-[9px] text-muted-foreground tabular-nums">
            {ticks.map((tk) => (
              <div
                key={tk}
                className="absolute top-0 bottom-0 flex flex-col justify-between"
                style={{ left: `${(tk / safeTotal) * 100}%` }}
              >
                <span>{fmtMark(tk)}</span>
                <span className="h-1.5 w-px bg-border" />
              </div>
            ))}
          </div>

          {/* Track 1: Scenes */}
          <div className="relative h-9 py-1 flex items-center">
            {spans.map((sp) => {
              const leftPct = (sp.start / safeTotal) * 100;
              const widthPct = Math.max(2, (sp.duration / safeTotal) * 100);
              const isSelected = sp.index === activeSceneIndex;
              return (
                <button
                  key={sp.scene.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectScene(sp.index);
                    onSeek(sp.start);
                  }}
                  style={{ left: `${leftPct}%`, width: `calc(${widthPct}% - 2px)` }}
                  className={`absolute top-1 bottom-1 rounded border px-1.5 text-left text-[10px] font-semibold text-white overflow-hidden whitespace-nowrap text-ellipsis transition ${
                    BEAT_COLORS[sp.scene.beat]
                  } ${isSelected ? "ring-2 ring-white shadow-md z-10" : "opacity-90"}`}
                  title={`Cảnh ${sp.index + 1} (${sp.scene.beat}) — ${sp.duration.toFixed(1)}s${sp.isRealTts ? " (TTS thật)" : " (ước tính)"}`}
                >
                  #{sp.index + 1} {sp.scene.beat} · {sp.duration.toFixed(1)}s
                </button>
              );
            })}
          </div>

          {/* Track 2: Subtitles + CTA block */}
          <div className="relative h-7 py-0.5">
            {spans.map((sp) => {
              const leftPct = (sp.start / safeTotal) * 100;
              const widthPct = Math.max(2, (sp.duration / safeTotal) * 100);
              const isCta = sp.index === lastCtaIdx;
              return (
                <div
                  key={`sub_${sp.scene.id}`}
                  style={{ left: `${leftPct}%`, width: `calc(${widthPct}% - 2px)` }}
                  className="absolute top-0.5 bottom-0.5 flex flex-col gap-0.5"
                >
                  <div className="flex-1 rounded-sm bg-zinc-700/80 dark:bg-zinc-600/80 px-1 text-[8px] leading-tight text-white/90 truncate flex items-center">
                    {sp.scene.display_text}
                  </div>
                  {isCta && (
                    <div className="h-2 rounded-sm bg-amber-400 text-[7px] font-bold text-zinc-950 leading-none px-1 truncate">
                      CTA
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Track 3: Constant BGM + SFX dots */}
          <div className="relative h-7 py-1">
            {bgmPath && bgmVolume > 0 ? (
              <div className="h-full w-full rounded-sm bg-indigo-500/30 border border-indigo-400/50 px-1.5 flex items-center gap-1 text-[9px] text-indigo-700 dark:text-indigo-200 truncate">
                <Volume2 className="h-2.5 w-2.5 shrink-0" />
                <span className="truncate">
                  {bgmPath} ({Math.round(bgmVolume * 100)}% đều)
                </span>
              </div>
            ) : (
              <div className="h-full w-full rounded-sm border border-dashed border-border px-1.5 flex items-center text-[9px] text-muted-foreground">
                Không có nhạc nền
              </div>
            )}
            {spans
              .filter((sp) => !!sp.scene.sfx_id)
              .map((sp) => (
                <div
                  key={`sfx_${sp.scene.id}`}
                  style={{ left: `${(sp.start / safeTotal) * 100}%` }}
                  className="pointer-events-none absolute top-0 bottom-0 flex items-center"
                  title={`SFX chuyển cảnh tại ${sp.start.toFixed(1)}s`}
                >
                  <span className="h-2.5 w-2.5 -ml-1 rounded-full bg-cyan-400 border border-zinc-900 shadow" />
                </div>
              ))}
          </div>

          {/* Playhead */}
          <div
            className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-rose-500 shadow z-20"
            style={{ left: `${playheadPct}%` }}
          >
            <span className="block h-2.5 w-2.5 -ml-[4px] -mt-0.5 rounded-full bg-rose-500" />
          </div>
        </div>
      </div>
    </div>
  );
}
