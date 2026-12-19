import { useEffect, useState } from "react";
import { FolderOpen, Play, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { fmtDur } from "@/lib/utils";
import type { VideoRecord } from "@/types";

export function VideosPage() {
  const [videos, setVideos] = useState<VideoRecord[]>([]);
  const [preview, setPreview] = useState<VideoRecord | null>(null);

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

  async function handleSchedule(id: number, value: string) {
    try {
      await api.rescheduleVideo(id, value || null);
      toast.success("Đã cập nhật lịch đăng");
      loadVideos();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function handleOpenFolder(id: number) {
    try {
      await api.openVideoFolder(id);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function handleDelete(id: number) {
    if (!confirm("Xóa video này?")) return;
    try {
      await api.deleteVideo(id);
      setVideos((prev) => prev.filter((v) => v.id !== id));
      toast.success("Đã xóa video");
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <div className="space-y-4">
      {videos.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-xs text-muted-foreground">
            Chưa có video nào được xuất
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {videos.map((v) => (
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
                <div className="flex items-center justify-between pt-1">
                  <Button size="xs" variant="outline" onClick={() => handleOpenFolder(v.id)}>
                    <FolderOpen className="h-3.5 w-3.5" /> Thư mục
                  </Button>
                  <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" onClick={() => handleDelete(v.id)}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={!!preview} onOpenChange={(o) => !o && setPreview(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="truncate pr-6">{preview?.title}</DialogTitle>
          </DialogHeader>
          {preview?.url && (
            <video src={preview.url} controls autoPlay className="w-full rounded-lg max-h-[75vh] bg-black" />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
