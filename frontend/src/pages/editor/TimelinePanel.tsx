import { Minus, Plus, Maximize2 } from "lucide-react";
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
  onAddText,
  onAddMeme,
  onAddSfx,
}: TimelinePanelProps) {
  const totalWidth = Math.max(600, Math.ceil(timeline.total * pps));

  function handleFit() {
    const target = Math.max(12, Math.min(72, Math.floor(900 / Math.max(1, timeline.total))));
    onPpsChange(target);
  }

  return (
    <Card>
      <CardContent className="p-3 space-y-2">
        <div className="flex flex-wrap items-center gap-2 pb-2 border-b">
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
          </div>

          <div className="flex-1 overflow-x-auto pb-1">
            <div className="relative space-y-1.5" style={{ width: totalWidth }}>
              <div
                className="h-4 border-b relative cursor-pointer select-none"
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  onSeek(Math.max(0, Math.min(timeline.total, (e.clientX - rect.left) / pps)));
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

              <div
                className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-primary z-10"
                style={{ left: t * pps }}
              />
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
