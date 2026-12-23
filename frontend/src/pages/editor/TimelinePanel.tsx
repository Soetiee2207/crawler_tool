import { ArrowDown, ArrowUp, Maximize2, Merge, Minus, Music, Plus, Scissors } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { ComputedTimeline } from "@/lib/timeline";
import type { Project } from "@/types";
import type { Selection } from "./types";

interface TimelinePanelProps {
  project: Project;
  timeline: ComputedTimeline;
  sel: Selection;
  onSelect: (sel: Selection, seekTo?: number) => void;
  t: number;
  onSeek: (nextT: number) => void;
  pps: number;
  onPpsChange: (next: number) => void;
  onAddSegment: () => void;
  onSplitSegment: () => void;
  onMergeSegment: () => void;
  onMoveSegment: (dir: -1 | 1) => void;
  onAddText: () => void;
  onAddMeme: () => void;
  onAddSfx: () => void;
}

export function TimelinePanel({
  project,
  timeline,
  sel,
  onSelect,
  t,
  onSeek,
  pps,
  onPpsChange,
  onAddSegment,
  onSplitSegment,
  onMergeSegment,
  onMoveSegment,
  onAddText,
  onAddMeme,
  onAddSfx,
}: TimelinePanelProps) {
  const totalWidth = Math.max(600, Math.ceil(timeline.total * pps));
  const segIdx = sel?.type === "seg" ? project.segments.findIndex((s) => s.id === sel.id) : -1;

  function handleFit() {
    const target = Math.max(12, Math.min(72, Math.floor(900 / Math.max(1, timeline.total))));
    onPpsChange(target);
  }

  function handleRulerPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    const el = e.currentTarget;
    const seekAt = (clientX: number) => {
      const rect = el.getBoundingClientRect();
      onSeek(Math.max(0, Math.min(timeline.total, (clientX - rect.left) / pps)));
    };
    seekAt(e.clientX);
    const onMove = (ev: PointerEvent) => seekAt(ev.clientX);
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  return (
    <Card>
      <CardContent className="p-3 space-y-2">
        <div className="flex flex-wrap items-center gap-1.5 pb-2 border-b">
          <Button size="xs" variant="outline" onClick={onAddSegment} title="Thêm thẻ mới">
            <Plus className="h-3 w-3" /> Thẻ
          </Button>
          <Button size="xs" variant="outline" disabled={segIdx < 0} onClick={onSplitSegment} title="Tách đôi thẻ">
            <Scissors className="h-3 w-3" /> Tách
          </Button>
          <Button
            size="xs"
            variant="outline"
            disabled={segIdx < 0 || segIdx >= project.segments.length - 1}
            onClick={onMergeSegment}
            title="Gộp với thẻ sau"
          >
            <Merge className="h-3 w-3" /> Gộp
          </Button>
          <Button size="icon" variant="ghost" className="h-6 w-6" disabled={segIdx <= 0} onClick={() => onMoveSegment(-1)} title="Đưa thẻ lên">
            <ArrowUp className="h-3 w-3" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            className="h-6 w-6"
            disabled={segIdx < 0 || segIdx >= project.segments.length - 1}
            onClick={() => onMoveSegment(1)}
            title="Đưa thẻ xuống"
          >
            <ArrowDown className="h-3 w-3" />
          </Button>
          <span className="h-4 w-px bg-border mx-0.5" />
          <Button size="xs" variant="outline" onClick={onAddText}>
            <Plus className="h-3 w-3" /> Chữ
          </Button>
          <Button size="xs" variant="outline" onClick={onAddMeme}>
            <Plus className="h-3 w-3" /> Meme
          </Button>
          <Button size="xs" variant="outline" onClick={onAddSfx}>
            <Plus className="h-3 w-3" /> SFX
          </Button>
          <div className="ml-auto flex items-center gap-1.5 text-xs">
            <Button
              size="icon"
              variant="ghost"
              className="h-6 w-6"
              title="Thu nhỏ"
              onClick={() => onPpsChange(Math.max(12, pps - 8))}
            >
              <Minus className="h-3 w-3" />
            </Button>
            <input
              type="range"
              min={12}
              max={72}
              value={pps}
              onChange={(e) => onPpsChange(Number(e.target.value))}
              className="w-24 accent-rose-600"
            />
            <Button
              size="icon"
              variant="ghost"
              className="h-6 w-6"
              title="Phóng to"
              onClick={() => onPpsChange(Math.min(72, pps + 8))}
            >
              <Plus className="h-3 w-3" />
            </Button>
            <Button size="xs" variant="outline" className="h-6 px-2" onClick={handleFit} title="Vừa khung">
              <Maximize2 className="h-3 w-3" /> Fit
            </Button>
          </div>
        </div>

        <div className="flex text-xs">
          <div className="w-16 shrink-0 space-y-1.5 pt-5 text-muted-foreground font-medium">
            <div className="h-9 flex items-center">Thẻ</div>
            <div className="h-7 flex items-center">Meme</div>
            <div className="h-7 flex items-center">SFX</div>
            <div className="h-7 flex items-center">Chữ</div>
            <div className="h-6 flex items-center gap-1"><Music className="h-3 w-3" /> BGM</div>
          </div>

          <div className="flex-1 overflow-x-auto pb-1">
            <div className="relative space-y-1.5" style={{ width: totalWidth }}>
              <div
                className="h-4 border-b relative cursor-pointer select-none"
                onPointerDown={handleRulerPointerDown}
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
                      onClick={() => onSelect({ type: "seg", id: s.id }, sp.start)}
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
                      onClick={() => onSelect({ type: "meme", id: m.id }, sp.start)}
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
                      onClick={() => onSelect({ type: "sfx", id: x.id }, sp.start)}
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
                      onClick={() => onSelect({ type: "text", id: x.id }, sp.start)}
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

              <div className="relative h-6 rounded bg-muted/30 flex items-center">
                {project.music[0] ? (
                  <div className="h-5 w-full rounded bg-indigo-500/20 border border-indigo-400/40 px-2 flex items-center text-[10px] text-indigo-700 dark:text-indigo-200 truncate">
                    {project.music[0].path.split("/").pop()} · {Math.round((project.music[0].volume ?? 0.2) * 100)}%
                    {project.auto_ducking ? " (tự giảm)" : " (chạy đều)"}
                  </div>
                ) : (
                  <div className="h-5 w-full rounded border border-dashed border-border px-2 flex items-center text-[10px] text-muted-foreground">
                    Chưa chọn nhạc nền
                  </div>
                )}
              </div>

              <div
                className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-primary z-10"
                style={{ left: t * pps }}
              >
                <span className="block h-2.5 w-2.5 -ml-[4px] rounded-full bg-primary" />
              </div>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
