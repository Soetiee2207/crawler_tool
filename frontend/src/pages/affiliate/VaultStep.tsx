import { useMemo, useState } from "react";
import { Check, Copy, Download, Film, Image as ImageIcon, Loader2, MessageSquare, Star, Upload, X } from "lucide-react";
import { EmptyState } from "@/components/shared/EmptyState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { AffiliateReviewMediaItem, AffiliateVaultItem } from "@/types";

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

const MEDIA_DL_BADGE: Record<
  AffiliateReviewMediaItem["status"],
  { label: string; variant: "secondary" | "success" | "destructive" }
> = {
  remote: { label: "Chưa tải", variant: "secondary" },
  downloaded: { label: "Đã tải", variant: "success" },
  failed: { label: "Lỗi tải", variant: "destructive" },
};

export function formatTrimInput(ranges: [number, number][]): string {
  return ranges.map(([a, b]) => `${a}-${b}`).join(", ");
}

interface VaultStepProps {
  productId: string;
  vault: AffiliateVaultItem[];
  reviewMedia: AffiliateReviewMediaItem[];
  downloading: boolean;
  downloadingReviewMedia: boolean;
  downloadStatus?: string;
  uploadingSelf: boolean;
  onDownload: (url: string) => Promise<void>;
  onDownloadReviewMedia: (mediaIds: string[], selectAsBroll: boolean, permissionNoted: boolean) => Promise<void>;
  onUploadSelfShot: (file: File | undefined) => void;
  onCopyDm: (vid: string) => void;
  onMarkContacted: (vid: string) => void;
  onOpenApprove: (item: AffiliateVaultItem) => void;
  onReject: (vid: string) => void;
  onToggleSelect: (vid: string, selected: boolean) => void;
}

export function VaultStep({
  productId,
  vault,
  reviewMedia,
  downloading,
  downloadingReviewMedia,
  downloadStatus,
  uploadingSelf,
  onDownload,
  onDownloadReviewMedia,
  onUploadSelfShot,
  onCopyDm,
  onMarkContacted,
  onOpenApprove,
  onReject,
  onToggleSelect,
}: VaultStepProps) {
  const [refUrl, setRefUrl] = useState("");
  const [filter, setFilter] = useState<"all" | "review_feed" | "pending" | "approved" | "images" | "self_shot">(
    reviewMedia.length > 0 ? "review_feed" : "all"
  );
  const [mediaFilter, setMediaFilter] = useState<"all" | "video" | "image">("all");
  const [pickedIds, setPickedIds] = useState<Set<string>>(new Set());
  const [permissionNoted, setPermissionNoted] = useState(false);

  const visibleReviewMedia = useMemo(() => {
    if (mediaFilter === "all") return reviewMedia;
    return reviewMedia.filter((m) => m.media_type === mediaFilter);
  }, [reviewMedia, mediaFilter]);

  const filteredVault = useMemo(() => {
    if (filter === "all") return vault;
    if (filter === "pending") return vault.filter((v) => v.status === "pending" || v.status === "contacted");
    if (filter === "approved")
      return vault.filter(
        (v) => (v.media_type ?? "video") === "video" && (v.status === "approved" || v.status === "self_shot")
      );
    if (filter === "images") return vault.filter((v) => v.media_type === "image");
    return vault.filter((v) => v.status === "self_shot");
  }, [vault, filter]);

  function togglePick(id: string) {
    setPickedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleDownloadSelected() {
    const ids = Array.from(pickedIds);
    if (ids.length === 0) return;
    await onDownloadReviewMedia(ids, true, permissionNoted);
    setPickedIds(new Set());
  }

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
              ["review_feed", `Media từ Review TikTok Shop (${reviewMedia.length})`],
              ["all", `Kho Vault (${vault.length})`],
              [
                "approved",
                `Video nền sẵn sàng (${
                  vault.filter((v) => (v.media_type ?? "video") === "video" && (v.status === "approved" || v.status === "self_shot")).length
                })`,
              ],
              ["pending", `Chờ duyệt (${vault.filter((v) => v.status === "pending" || v.status === "contacted").length})`],
              ["images", `Ảnh review (${vault.filter((v) => v.media_type === "image").length})`],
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

      {filter === "review_feed" ? (
        reviewMedia.length === 0 ? (
          <EmptyState
            title="Chưa có media từ review TikTok Shop"
            description="Mở trang sản phẩm TikTok Shop bằng Chrome/Edge đã cài Extension 'TikTok Shop Grabber', cuộn phần Đánh giá rồi bấm 'Gửi sang Affiliate Studio'."
          />
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2 text-xs">
              <div className="flex items-center gap-1.5 flex-wrap">
                {([
                  ["all", `Tất cả (${reviewMedia.length})`],
                  ["video", `Chỉ Video (${reviewMedia.filter((m) => m.media_type === "video").length})`],
                  ["image", `Chỉ Ảnh (${reviewMedia.filter((m) => m.media_type === "image").length})`],
                ] as const).map(([k, lbl]) => (
                  <Button
                    key={k}
                    size="xs"
                    variant={mediaFilter === k ? "secondary" : "ghost"}
                    onClick={() => setMediaFilter(k)}
                  >
                    {lbl}
                  </Button>
                ))}
              </div>
              <div className="flex items-center gap-3 flex-wrap">
                <label className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={permissionNoted}
                    onChange={(e) => setPermissionNoted(e.target.checked)}
                    className="h-3.5 w-3.5 accent-primary"
                  />
                  Đã ghi nhận xin phép
                </label>
                <Button
                  size="sm"
                  disabled={pickedIds.size === 0 || downloadingReviewMedia}
                  onClick={handleDownloadSelected}
                >
                  {downloadingReviewMedia ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  Tải &amp; Chọn làm nền B-roll ({pickedIds.size})
                </Button>
              </div>
            </div>

            {downloadStatus && (
              <div className="text-[11px] text-primary px-1">{downloadStatus}</div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {visibleReviewMedia.map((m) => {
                const checked = pickedIds.has(m.id);
                const dlBadge = MEDIA_DL_BADGE[m.status];
                const localUrl =
                  m.status === "downloaded" && m.local_path
                    ? `/affiliate-files/products/${encodeURIComponent(productId)}/media/${m.local_path}`
                    : "";
                const previewSrc = localUrl || m.source_url;
                return (
                  <Card
                    key={m.id}
                    className={cn(
                      "transition-colors",
                      checked ? "border-primary ring-1 ring-primary" : "hover:border-primary/40"
                    )}
                  >
                    <CardContent className="p-3 space-y-2 text-xs">
                      <div
                        className="relative h-44 rounded overflow-hidden bg-black/90 cursor-pointer"
                        onClick={() => togglePick(m.id)}
                      >
                        {m.media_type === "video" ? (
                          localUrl ? (
                            <video src={localUrl} controls className="h-full w-full object-contain" onClick={(e) => e.stopPropagation()} />
                          ) : m.poster_url ? (
                            <img src={m.poster_url} alt="" className="h-full w-full object-cover opacity-90" />
                          ) : (
                            <video src={m.source_url} muted playsInline className="h-full w-full object-cover" />
                          )
                        ) : (
                          <img src={previewSrc} alt="" className="h-full w-full object-cover bg-muted" loading="lazy" />
                        )}

                        <Badge className="absolute bottom-1.5 left-1.5 gap-1 text-[10px]" variant="secondary">
                          {m.media_type === "video" ? <Film className="h-2.5 w-2.5" /> : <ImageIcon className="h-2.5 w-2.5" />}
                          {m.media_type === "video" ? "Video" : "Ảnh"}
                        </Badge>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => togglePick(m.id)}
                          onClick={(e) => e.stopPropagation()}
                          className="absolute top-2 right-2 h-4 w-4 accent-primary cursor-pointer"
                        />
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold truncate">
                          {m.author_name || m.author_handle || "Người đánh giá"}
                          {m.rating != null && (
                            <span className="ml-1.5 inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400">
                              <Star className="h-3 w-3 fill-current" /> {m.rating}
                            </span>
                          )}
                        </span>
                        <Badge variant={dlBadge.variant}>{dlBadge.label}</Badge>
                      </div>
                      {m.author_handle && m.author_handle !== m.author_name && (
                        <div className="text-[11px] text-muted-foreground">{m.author_handle}</div>
                      )}
                      {m.review_text && (
                        <div className="text-[11px] text-muted-foreground line-clamp-3 leading-relaxed">
                          {m.review_text}
                        </div>
                      )}
                      {m.status === "failed" && m.error && (
                        <div className="text-[11px] text-destructive line-clamp-2">{m.error}</div>
                      )}
                      {m.selected_as_broll && m.media_type === "video" && (
                        <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                          ✓ Đang chọn làm nền B-roll
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </div>
        )
      ) : filteredVault.length === 0 ? (
        <EmptyState
          title="Chưa có clip/ảnh nào trong bộ lọc này"
          description="Chọn media từ tab 'Media từ Review TikTok Shop', tải link tham khảo, hoặc upload clip tự quay."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {filteredVault.map((v) => {
            const badge = STATUS_BADGE[v.status];
            const isImage = v.media_type === "image";
            const isApprovedVideo = !isImage && (v.status === "approved" || v.status === "self_shot");
            return (
              <Card key={v.video_id}>
                <CardContent className="p-3 space-y-2 text-xs">
                  {isImage ? (
                    <img
                      src={v.file_url}
                      alt={v.caption || v.video_id}
                      className="w-full h-48 rounded bg-black/5 object-contain"
                    />
                  ) : (
                    <video
                      src={v.file_url}
                      poster={v.thumb_url || undefined}
                      controls
                      className="w-full h-48 rounded bg-black object-contain"
                    />
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium truncate">
                      {v.creator_handle || v.video_id}
                      {v.review_rating != null && (
                        <span className="ml-1.5 text-amber-600 dark:text-amber-400">★{v.review_rating}</span>
                      )}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      {isImage && <Badge variant="outline">Ảnh</Badge>}
                      <Badge variant={badge.variant}>{badge.label}</Badge>
                    </div>
                  </div>
                  {(v.review_text || v.caption) && (
                    <div className="text-[11px] text-muted-foreground line-clamp-2">{v.review_text || v.caption}</div>
                  )}
                  <div className="text-[11px] text-muted-foreground">
                    {isImage
                      ? `${v.width}x${v.height} • Ảnh đính kèm thẻ`
                      : `${v.duration}s • ${v.width}x${v.height} • Trim: ${formatTrimInput(v.trim_ranges) || "mặc định"}`}
                  </div>
                  {isApprovedVideo && (
                    <label className="flex items-center gap-2 text-[11px] font-medium cursor-pointer pt-0.5">
                      <input
                        type="checkbox"
                        checked={v.selected_for_render !== false}
                        onChange={(e) => onToggleSelect(v.video_id, e.target.checked)}
                        className="h-3.5 w-3.5 accent-primary"
                      />
                      Dùng làm nền render
                    </label>
                  )}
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
