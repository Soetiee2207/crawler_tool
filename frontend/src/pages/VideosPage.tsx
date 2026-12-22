import { useEffect, useMemo, useState } from "react";
import { Copy, Download, FolderOpen, Play, Trash2, Video } from "lucide-react";
import { toast } from "sonner";
import { CaptionHashtagsBox } from "@/components/shared/CaptionHashtagsBox";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { EmptyState } from "@/components/shared/EmptyState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { fmtDur } from "@/lib/utils";
import type { VideoRecord } from "@/types";

type ScheduleFilter = "all" | "unscheduled" | "scheduled" | "overdue";

function getScheduleStatus(v: VideoRecord): Exclude<ScheduleFilter, "all"> {
  if (!v.publish_at) return "unscheduled";
  const d = new Date(v.publish_at);
  if (!Number.isNaN(d.getTime()) && d.getTime() < Date.now()) return "overdue";
  return "scheduled";
}

export function VideosPage() {
  const [videos, setVideos] = useState<VideoRecord[]>([]);
  const [preview, setPreview] = useState<VideoRecord | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<ScheduleFilter>("all");
  const [deleteId, setDeleteId] = useState<number | null>(null);

  async function loadVideos() {
    try {
      setVideos(await api.getVideos());
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  useEffect(() => {
    loadVideos();
  }, []);

  const counts = useMemo(() => {
    const c = { all: videos.length, unscheduled: 0, scheduled: 0, overdue: 0 };
    for (const v of videos) c[getScheduleStatus(v)] += 1;
    return c;
  }, [videos]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return videos.filter((v) => {
      if (filter !== "all" && getScheduleStatus(v) !== filter) return false;
      if (q && !v.title.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [videos, filter, search]);

  async function handleSchedule(id: number, value: string) {
    try {
      await api.rescheduleVideo(id, value || null);
      toast.success("Đã cập nhật lịch đăng");
      loadVideos();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function handleCopyPath(path: string) {
    try {
      await navigator.clipboard.writeText(path);
      toast.success("Đã copy đường dẫn file");
    } catch {
      toast.error("Không copy được đường dẫn");
    }
  }

  async function handleOpenFolder(id: number) {
    try {
      await api.openVideoFolder(id);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function handleConfirmDelete() {
    if (deleteId === null) return;
    try {
      await api.deleteVideo(deleteId);
      setVideos((prev) => prev.filter((v) => v.id !== deleteId));
      toast.success("Đã xóa video");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setDeleteId(null);
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="p-3 flex flex-wrap items-center gap-2">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm tiêu đề video..."
            className="h-8 w-56 text-xs"
          />
          <div className="flex flex-wrap items-center gap-1.5">
            {([
              ["all", `Tất cả (${counts.all})`],
              ["unscheduled", `Chưa hẹn (${counts.unscheduled})`],
              ["scheduled", `Đã hẹn (${counts.scheduled})`],
              ["overdue", `Quá hạn (${counts.overdue})`],
            ] as const).map(([key, label]) => (
              <Button
                key={key}
                size="xs"
                variant={filter === key ? "default" : "outline"}
                onClick={() => setFilter(key)}
              >
                {label}
              </Button>
            ))}
          </div>
        </CardContent>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState
          icon={Video}
          title={videos.length === 0 ? "Chưa có video nào được xuất" : "Không có video khớp bộ lọc"}
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filtered.map((v) => {
            const st = getScheduleStatus(v);
            return (
              <Card key={v.id} className="overflow-hidden">
                <div
                  className="relative aspect-[9/14] bg-zinc-100 dark:bg-zinc-900 cursor-pointer group"
                  onClick={() => setPreview(v)}
                >
                  {v.thumb_url && (
                    <img src={v.thumb_url} alt={v.title} className="h-full w-full object-cover" />
                  )}
                  <div className="absolute inset-0 flex items-center justify-center bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity">
                    <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-white text-black shadow">
                      <Play className="h-5 w-5 ml-0.5" />
                    </span>
                  </div>
                  <Badge
                    variant={st === "overdue" ? "destructive" : st === "scheduled" ? "success" : "secondary"}
                    className="absolute top-2 left-2"
                  >
                    {st === "overdue" ? "Quá hạn" : st === "scheduled" ? "Đã hẹn" : "Chưa hẹn"}
                  </Badge>
                  <Badge className="absolute bottom-2 right-2 bg-black/75 text-white border-0">
                    {fmtDur(v.duration)}
                  </Badge>
                </div>
                <CardContent className="p-3 space-y-2.5">
                  <div className="text-xs font-semibold line-clamp-2 min-h-[32px]">{v.title}</div>
                  <Input
                    type="datetime-local"
                    value={v.publish_at || ""}
                    onChange={(e) => handleSchedule(v.id, e.target.value)}
                    className="h-8 text-xs"
                  />
                  <div className="flex items-center gap-1 pt-1">
                    <Button size="xs" variant="outline" className="flex-1" onClick={() => handleOpenFolder(v.id)}>
                      <FolderOpen className="h-3.5 w-3.5" /> Thư mục
                    </Button>
                    <Button
                      size="icon"
                      variant="outline"
                      className="h-7 w-7"
                      title="Copy đường dẫn file"
                      onClick={() => handleCopyPath(v.path)}
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </Button>
                    {v.url && (
                      <a
                        href={v.url}
                        download
                        title="Tải video"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md border hover:bg-accent"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </a>
                    )}
                    <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" onClick={() => setDeleteId(v.id)}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={!!preview} onOpenChange={(o) => !o && setPreview(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="truncate pr-6">{preview?.title}</DialogTitle>
          </DialogHeader>
          {preview && (
            <div className="space-y-2.5">
              {preview.url && (
                <video src={preview.url} controls autoPlay className="w-full rounded-lg max-h-[65vh] bg-black" />
              )}
              <div className="text-[11px] text-muted-foreground space-y-1 rounded-md bg-muted/50 p-2.5">
                <div className="flex justify-between">
                  <span>Thời lượng: <b className="text-foreground">{fmtDur(preview.duration)}</b></span>
                  <span>Lịch: <b className="text-foreground">{preview.publish_at || "Chưa hẹn"}</b></span>
                </div>
                <div className="truncate font-mono" title={preview.path}>{preview.path}</div>
              </div>
              <CaptionHashtagsBox
                caption={preview.config?.caption}
                hashtags={preview.config?.hashtags}
              />
            </div>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleteId !== null}
        onOpenChange={(o) => !o && setDeleteId(null)}
        title="Xóa video này?"
        description="File video sẽ bị xóa khỏi ổ đĩa."
        confirmLabel="Xóa"
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
