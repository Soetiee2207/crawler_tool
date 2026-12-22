import { useState } from "react";
import { Copy, ExternalLink, Puzzle, Save } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

interface IngestStepProps {
  sourceUrl: string;
  reviewCount: number;
  reviewMediaCount: number;
  priceToday: string;
  onPriceChange: (v: string) => void;
  threadsRaw: string;
  onThreadsChange: (v: string) => void;
  shopRaw: string;
  onShopChange: (v: string) => void;
  reviewsRaw: string;
  onReviewsChange: (v: string) => void;
  onSave: () => void;
  onCopyBookmarklet: () => void;
}

export function IngestStep({
  sourceUrl,
  reviewCount,
  reviewMediaCount,
  priceToday,
  onPriceChange,
  threadsRaw,
  onThreadsChange,
  shopRaw,
  onShopChange,
  reviewsRaw,
  onReviewsChange,
  onSave,
  onCopyBookmarklet,
}: IngestStepProps) {
  const [guideOpen, setGuideOpen] = useState(false);

  return (
    <Card>
      <CardHeader className="py-3 px-4 flex-row items-center justify-between space-y-0 gap-2 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <CardTitle className="text-sm">Nguồn dữ liệu &amp; Giá hôm nay</CardTitle>
          <Badge variant={priceToday.trim() ? "success" : "warning"}>
            {priceToday.trim() ? "Đã có giá" : "Thiếu giá"}
          </Badge>
          {(reviewCount > 0 || reviewMediaCount > 0) && (
            <Badge variant="secondary">
              {reviewCount} review • {reviewMediaCount} media
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <Button size="sm" variant="outline" onClick={() => setGuideOpen(true)}>
            <Puzzle className="h-3.5 w-3.5" /> Hướng dẫn Extension
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={onCopyBookmarklet}
            title="Phương án dự phòng: copy Bookmarklet chạy trực tiếp trên tab TikTok Shop đang mở sẵn"
          >
            <Copy className="h-3.5 w-3.5" /> Bookmarklet
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-3 text-xs">
        {sourceUrl && (
          <div className="flex items-center justify-between gap-2 rounded-lg border bg-muted/30 px-3 py-2">
            <div className="min-w-0 truncate">
              <span className="font-medium mr-1.5">Link TikTok Shop:</span>
              <span className="text-muted-foreground">{sourceUrl}</span>
            </div>
            <a
              href={sourceUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-primary hover:underline shrink-0 font-medium"
            >
              Mở <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        )}

        <div className="max-w-xs">
          <label className="font-medium">Giá xác nhận hôm nay (bắt buộc)</label>
          <Input
            value={priceToday}
            onChange={(e) => onPriceChange(e.target.value)}
            placeholder="VD: 149k (kèm freeship)"
            className="mt-1 h-8 text-xs"
          />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="font-medium">Insight / Nỗi đau (Threads)</label>
            <Textarea
              rows={7}
              value={threadsRaw}
              onChange={(e) => onThreadsChange(e.target.value)}
              placeholder="Dán các câu comment/tâm sự thật trên Threads..."
              className="mt-1 text-xs"
            />
          </div>
          <div>
            <label className="font-medium">Thông số &amp; Fact (TikTok Shop)</label>
            <Textarea
              rows={7}
              value={shopRaw}
              onChange={(e) => onShopChange(e.target.value)}
              placeholder="Pin 4000mAh, 3 cấp gió, nặng 180g..."
              className="mt-1 text-xs"
            />
          </div>
          <div>
            <label className="font-medium">Đánh giá / Nhược điểm thật</label>
            <Textarea
              rows={7}
              value={reviewsRaw}
              onChange={(e) => onReviewsChange(e.target.value)}
              placeholder="Bật mức 3 hơi ồn, giao 2 ngày..."
              className="mt-1 text-xs"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <Button size="sm" onClick={onSave}>
            <Save className="h-3.5 w-3.5" /> Lưu nguồn &amp; Giá hôm nay
          </Button>
        </div>
      </CardContent>

      <Dialog open={guideOpen} onOpenChange={setGuideOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base">Cài &amp; dùng Chrome Extension nội bộ</DialogTitle>
          </DialogHeader>
          <div className="space-y-2.5 text-xs leading-relaxed">
            <p className="text-muted-foreground">
              Extension chạy trực tiếp trên trình duyệt thật của bạn (không dùng Playwright/bot) để bắt JSON gốc của ảnh/video review và tránh lỗi <code>blob:</code>.
            </p>
            <ol className="list-decimal pl-4 space-y-1.5">
              <li>
                Mở <code>chrome://extensions</code> (hoặc <code>edge://extensions</code>) và bật <strong>Developer mode</strong>.
              </li>
              <li>
                Bấm <strong>Load unpacked</strong> và chọn thư mục <code>extensions/tiktok_shop_grabber</code> trong dự án.
              </li>
              <li>
                Tự mở trang sản phẩm TikTok Shop, cuộn xuống phần <strong>Đánh giá</strong> để extension gom review + link gốc ảnh/video.
              </li>
              <li>
                Bấm biểu tượng <strong>TikTok Shop Grabber</strong> → kiểm tra số liệu → bấm <strong>Gửi sang Affiliate Studio</strong>.
              </li>
              <li>
                Chuyển sang bước <strong>2. Kho B-roll (Vault) → Media từ Review TikTok Shop</strong> để xem trước, tick chọn và tải làm nền video.
              </li>
            </ol>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
