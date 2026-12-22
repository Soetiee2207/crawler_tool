import { Check, Clock, Eye, Film, Loader2, Play, RefreshCw, Square, Volume2, Wand2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { SaveState } from "@/hooks/useDebouncedCallback";
import type { Project } from "@/types";

interface ReviewActionBarProps {
  project: Project;
  totalWords: number;
  estDuration: number;
  saveState: SaveState;
  bgmOptions: { path: string; label: string }[];
  checkingPacing: boolean;
  rendering: boolean;
  playingAll: boolean;
  canRegenerate: boolean;
  onUpdateProject: (next: Project) => void;
  onOpenRaw: () => void;
  onOpenRegenerate: () => void;
  onTogglePlayAll: () => void;
  onCheckPacing: () => void;
  onOpenTimeline: () => void;
  onRender: () => void;
}

export function ReviewActionBar({
  project,
  totalWords,
  estDuration,
  saveState,
  bgmOptions,
  checkingPacing,
  rendering,
  playingAll,
  canRegenerate,
  onUpdateProject,
  onOpenRaw,
  onOpenRegenerate,
  onTogglePlayAll,
  onCheckPacing,
  onOpenTimeline,
  onRender,
}: ReviewActionBarProps) {
  return (
    <Card className="sticky top-15 z-30 border-zinc-200/90 dark:border-zinc-800 shadow-sm">
      <CardContent className="p-3 flex flex-wrap items-center gap-2">
        <Input
          value={project.name}
          onChange={(e) => onUpdateProject({ ...project, name: e.target.value })}
          placeholder="Tên video..."
          className="h-8 w-48 text-xs font-medium"
        />

        <Badge variant={totalWords >= 110 && totalWords <= 160 ? "success" : "warning"}>
          {totalWords} từ
        </Badge>
        <Badge variant="outline" className="gap-1">
          <Clock className="h-3 w-3" /> ~{estDuration}s
        </Badge>

        {saveState === "saving" && <span className="text-[11px] text-muted-foreground">Đang lưu...</span>}
        {saveState === "saved" && (
          <span className="text-[11px] text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-0.5">
            <Check className="h-3 w-3" /> Đã lưu
          </span>
        )}

        <NativeSelect
          value={project.music[0]?.path || ""}
          onChange={(e) => {
            const path = e.target.value;
            onUpdateProject({
              ...project,
              music: path ? [{ id: "bgm_1", path, start: 0, end: null, volume: 0.4 }] : [],
            });
          }}
          className="h-8 w-44 text-xs"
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
            onCheckedChange={(v) => onUpdateProject({ ...project, auto_ducking: v })}
          />
        </div>

        <div className="flex items-center gap-1.5 rounded-md border px-2 h-8 text-xs">
          <span>Card trắng</span>
          <Switch
            checked={project.theme === "light"}
            onCheckedChange={(v) => onUpdateProject({ ...project, theme: v ? "light" : "dark" })}
          />
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <Button size="sm" variant="outline" onClick={onTogglePlayAll}>
            {playingAll ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {playingAll ? "Dừng" : "Nghe hết"}
          </Button>
          {canRegenerate ? (
            <Button size="sm" variant="outline" onClick={onOpenRegenerate}>
              <RefreshCw className="h-3.5 w-3.5" /> Dựng lại
            </Button>
          ) : (
            <Button size="sm" variant="outline" onClick={onOpenRaw}>
              <Wand2 className="h-3.5 w-3.5" /> Tạo mới
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={onCheckPacing} disabled={checkingPacing}>
            {checkingPacing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Volume2 className="h-3.5 w-3.5" />}
            Nhịp TTS
          </Button>
          <Button size="sm" variant="outline" onClick={onOpenTimeline}>
            <Eye className="h-3.5 w-3.5" /> Pre-Export
          </Button>
          <Button size="sm" onClick={onRender} disabled={rendering}>
            {rendering ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Film className="h-3.5 w-3.5" />}
            Tạo TTS &amp; Xuất
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
