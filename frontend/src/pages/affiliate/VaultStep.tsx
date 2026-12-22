import { useMemo, useState } from "react";
import { Check, Copy, Download, Loader2, MessageSquare, Upload, X } from "lucide-react";
import { EmptyState } from "@/components/shared/EmptyState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { AffiliateVaultItem } from "@/types";

const STATUS_BADGE: Record<
  AffiliateVaultItem["status"],
  { label: string; variant: "secondary" | "outline" | "default" | "destructive" | "warning" | "success" }
> = {
  pending: { label: "Chờ xin phép", variant: "warning" },
  contacted: { label: "Đã nhắn DM", variant: "secondary" },
  approved: { label: "Đã duyệt B-roll", variant: "success" },
  rejected: { label: "Từ chối", variant: "destructive" },
  self_shot: { label: "Tự quay", variant: "success" },
};

export function formatTrimInput(ranges: [number, number][]): string {
  return ranges.map(([a, b]) => `${a}-${b}`).join(", ");
}

interface VaultStepProps {
  vault: AffiliateVaultItem[];
  downloading: boolean;
  uploadingSelf: boolean;
  onDownload: (url: string) => Promise<void>;
  onUploadSelfShot: (file: File | undefined) => void;
  onCopyDm: (vid: string) => void;
  onMarkContacted: (vid: string) => void;
  onOpenApprove: (item: AffiliateVaultItem) => void;
  onReject: (vid: string) => void;
}

export function VaultStep({
  vault,
  downloading,
  uploadingSelf,
  onDownload,
  onUploadSelfShot,
  onCopyDm,
  onMarkContacted,
  onOpenApprove,
  onReject,
}: VaultStepProps) {
  const [refUrl, setRefUrl] = useState("");
  const [filter, setFilter] = useState<"all" | "pending" | "approved" | "self_shot">("all");

  const filtered = useMemo(() => {
    if (filter === "all") return vault;
    if (filter === "pending") return vault.filter((v) => v.status === "pending" || v.status === "contacted");
    if (filter === "approved") return vault.filter((v) => v.status === "approved" || v.status === "self_shot");
    return vault.filter((v) => v.status === "self_shot");
  }, [vault, filter]);

  return (
    <div className="space-y-3">
      <Card>
        <CardContent className="p-3 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={refUrl}
              onChange={(e) => setRefUrl(e.target.value)}
              placeholder="Dán link TikTok / video tham khảo..."
              className="h-8 flex-1 min-w-[240px] text-xs"
            />
            <Button
              size="sm"
              disabled={downloading || !refUrl.trim()}
              onClick={async () => {
                await onDownload(refUrl.trim());
                setRefUrl("");
              }}
            >
              {downloading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
              Tải tham khảo
            </Button>

            <label className="inline-flex">
              <input
                type="file"
                accept=".mp4,.mov,.webm,.mkv"
                className="hidden"
                onChange={(e) => onUploadSelfShot(e.target.files?.[0])}
              />
              <span className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border text-xs font-medium cursor-pointer hover:bg-muted">
                {uploadingSelf ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                Upload tự quay
              </span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {([
              ["all", `Tất cả (${vault.length})`],
              ["pending", `Chờ duyệt (${vault.filter((v) => v.status === "pending" || v.status === "contacted").length})`],
              ["approved", `Sẵn sàng (${vault.filter((v) => v.status === "approved" || v.status === "self_shot").length})`],
              ["self_shot", `Tự quay (${vault.filter((v) => v.status === "self_shot").length})`],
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
          title="Chưa có clip nào trong bộ lọc này"
          description="Tải link tham khảo để xin phép hoặc upload clip tự quay."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {filtered.map((v) => {
            const badge = STATUS_BADGE[v.status];
            return (
              <Card key={v.video_id}>
                <CardContent className="p-3 space-y-2 text-xs">
                  <video
                    src={v.file_url}
                    poster={v.thumb_url || undefined}
                    controls
                    className="w-full h-48 rounded bg-black object-contain"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium truncate">{v.creator_handle || v.video_id}</span>
                    <Badge variant={badge.variant}>{badge.label}</Badge>
                  </div>
                  <div className="text-[11px] text-muted-foreground line-clamp-2">{v.caption}</div>
                  <div className="text-[11px] text-muted-foreground">
                    {v.duration}s • {v.width}x{v.height} • Trim: {formatTrimInput(v.trim_ranges) || "mặc định"}
                  </div>
                  {v.permission_note && (
                    <div className="text-[11px] text-emerald-600 dark:text-emerald-400">
                      Ghi chú: {v.permission_note}
                    </div>
                  )}
                  {v.status !== "self_shot" && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <Button size="xs" variant="outline" onClick={() => onCopyDm(v.video_id)}>
                        <Copy className="h-3 w-3" /> Mẫu DM
                      </Button>
                      {v.status === "pending" && (
                        <Button size="xs" variant="outline" onClick={() => onMarkContacted(v.video_id)}>
                          <MessageSquare className="h-3 w-3" /> Đã nhắn
                        </Button>
                      )}
                      {v.status !== "approved" && (
                        <Button size="xs" onClick={() => onOpenApprove(v)}>
                          <Check className="h-3 w-3" /> Duyệt
                        </Button>
                      )}
                      {v.status !== "rejected" && (
                        <Button size="xs" variant="ghost" className="text-destructive" onClick={() => onReject(v.video_id)}>
                          <X className="h-3 w-3" /> Từ chối
                        </Button>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
