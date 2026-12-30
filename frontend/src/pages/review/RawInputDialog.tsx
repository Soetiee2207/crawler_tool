import { useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import {
  DEFAULT_DIRECTOR_OPTIONS,
  DirectorOptionsBar,
} from "@/components/shared/DirectorOptionsBar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { InfoTip } from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import type { DirectorOptions, Project } from "@/types";

interface RawInputDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onGenerated: (project: Project, stats: { scene_count: number; word_count: number }) => void;
  onOpenPromptLibrary?: () => void;
}

export function RawInputDialog({ open, onOpenChange, onGenerated, onOpenPromptLibrary }: RawInputDialogProps) {
  const [rawUser, setRawUser] = useState("tac_gia");
  const [rawPost, setRawPost] = useState("");
  const [rawComments, setRawComments] = useState("");
  const [rawExtra, setRawExtra] = useState("");
  const [directorOpts, setDirectorOpts] = useState<DirectorOptions>(DEFAULT_DIRECTOR_OPTIONS);
  const [generating, setGenerating] = useState(false);

  async function handleGenerate() {
    if (!rawPost.trim()) {
      toast.error("Nhập nội dung bài viết");
      return;
    }
    setGenerating(true);
    try {
      const res = await api.aiDirect({
        raw_post_username: rawUser,
        raw_post_text: rawPost,
        raw_comments_text: rawComments,
        extra_instruction: rawExtra,
        target_duration: directorOpts.target_duration,
        story_style: directorOpts.story_style,
        two_pass_polish: directorOpts.two_pass_polish,
      });
      onGenerated(res.project, { scene_count: res.stats.scene_count, word_count: res.stats.word_count });
      onOpenChange(false);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setGenerating(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-primary" /> Tạo kịch bản AI từ nội dung thô
            <InfoTip text="Dán bài Threads và 10–30 comment thô (mỗi dòng 1 comment, dạng '@user: nội dung'). AI dựng kịch bản 5 nhịp theo độ dài đã chọn (mặc định 140–185 từ / ~42–55s)." />
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <label className="text-xs font-medium">Tác giả bài gốc</label>
            <Input value={rawUser} onChange={(e) => setRawUser(e.target.value)} placeholder="tac_gia" />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium">Nội dung bài viết</label>
            <Textarea
              rows={4}
              value={rawPost}
              onChange={(e) => setRawPost(e.target.value)}
              placeholder="Dán nội dung bài viết Threads..."
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium">Danh sách comment thô</label>
            <Textarea
              rows={6}
              value={rawComments}
              onChange={(e) => setRawComments(e.target.value)}
              placeholder={"@user1: Comment thứ nhất\n@user2: Comment thứ hai..."}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium">Ghi chú thêm (tùy chọn)</label>
            <Input
              value={rawExtra}
              onChange={(e) => setRawExtra(e.target.value)}
              placeholder="vd: Giữ giọng cà khịa, tập trung vào comment gắt"
            />
          </div>
          <DirectorOptionsBar
            value={directorOpts}
            onChange={setDirectorOpts}
            onOpenPromptLibrary={
              onOpenPromptLibrary
                ? () => {
                    onOpenChange(false);
                    onOpenPromptLibrary();
                  }
                : undefined
            }
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Hủy
            </Button>
            <Button onClick={handleGenerate} disabled={generating}>
              {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              Dựng kịch bản AI
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
