import { BookText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import type { DirectorOptions, StoryStyle, TargetDuration } from "@/types";

export const DEFAULT_DIRECTOR_OPTIONS: DirectorOptions = {
  target_duration: "standard",
  story_style: "auto",
  two_pass_polish: true,
  template_id: null,
};

interface DirectorOptionsBarProps {
  value: DirectorOptions;
  onChange: (next: DirectorOptions) => void;
  compact?: boolean;
  onOpenPromptLibrary?: () => void;
  className?: string;
}

export function DirectorOptionsBar({
  value,
  onChange,
  compact = false,
  onOpenPromptLibrary,
  className,
}: DirectorOptionsBarProps) {
  return (
    <div className={cn("flex flex-wrap items-center gap-2 text-xs", className)}>
      <div className="flex items-center gap-1.5">
        {!compact && <span className="text-muted-foreground whitespace-nowrap">Độ dài:</span>}
        <NativeSelect
          value={value.target_duration}
          onChange={(e) => onChange({ ...value, target_duration: e.target.value as TargetDuration })}
          className={cn("text-xs", compact ? "h-8 w-40" : "h-8 w-44")}
          title="Độ dài kịch bản mục tiêu"
        >
          <option value="short">Ngắn (~30s · 95–125 từ)</option>
          <option value="standard">Chuẩn cuốn (~45–50s)</option>
          <option value="deep">Sâu (~60s · 185–225 từ)</option>
        </NativeSelect>
      </div>

      <div className="flex items-center gap-1.5">
        {!compact && <span className="text-muted-foreground whitespace-nowrap">Phong cách:</span>}
        <NativeSelect
          value={value.story_style}
          onChange={(e) => onChange({ ...value, story_style: e.target.value as StoryStyle })}
          className={cn("text-xs", compact ? "h-8 w-36" : "h-8 w-40")}
          title="Phong cách kể chuyện"
        >
          <option value="auto">Tự động</option>
          <option value="drama_story">Drama / Hóng biến</option>
          <option value="sarcastic_roast">Cà khịa / Hài mặn</option>
          <option value="debate_2_sides">Tranh luận 2 phe</option>
          <option value="deep_insight">Góc khuất / Thực tế</option>
        </NativeSelect>
      </div>

      <label
        className="inline-flex items-center gap-1.5 cursor-pointer select-none rounded-md border bg-background px-2.5 h-8 hover:bg-accent/50 transition-colors"
        title="Bước 1 viết nháp 5 nhịp, Bước 2 AI đóng vai Giám khảo Retention kiểm số từ, chuốt Hook/Re-hook và lọc văn AI"
      >
        <input
          type="checkbox"
          className="h-3.5 w-3.5 accent-primary cursor-pointer"
          checked={value.two_pass_polish}
          onChange={(e) => onChange({ ...value, two_pass_polish: e.target.checked })}
        />
        <span className="whitespace-nowrap">AI tự chuốt (2 bước)</span>
      </label>

      {onOpenPromptLibrary && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-8 text-xs text-muted-foreground hover:text-foreground"
          onClick={onOpenPromptLibrary}
          title="Xem và chỉnh sửa kho mẫu kịch bản AI"
        >
          <BookText className="h-3.5 w-3.5" />
          Sửa mẫu prompt
        </Button>
      )}
    </div>
  );
}
