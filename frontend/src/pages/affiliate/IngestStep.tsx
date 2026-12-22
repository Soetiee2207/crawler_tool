import { Copy, Save } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

interface IngestStepProps {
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
  return (
    <Card>
      <CardHeader className="py-3 px-4 flex-row items-center justify-between space-y-0">
        <div className="flex items-center gap-2">
          <CardTitle className="text-sm">Nguồn dữ liệu & Giá hôm nay</CardTitle>
          <Badge variant={priceToday.trim() ? "success" : "warning"}>
            {priceToday.trim() ? "Đã có giá" : "Thiếu giá"}
          </Badge>
        </div>
        <Button size="sm" variant="outline" onClick={onCopyBookmarklet}>
          <Copy className="h-3.5 w-3.5" /> Bookmarklet
        </Button>
      </CardHeader>
      <CardContent className="space-y-3 text-xs">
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
            <label className="font-medium">Thông số & Fact (TikTok Shop)</label>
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
            <Save className="h-3.5 w-3.5" /> Lưu nguồn & Giá hôm nay
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
