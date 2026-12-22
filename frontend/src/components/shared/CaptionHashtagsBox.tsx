import { useEffect, useState } from "react";
import { Copy, Hash } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

interface CaptionHashtagsBoxProps {
  caption?: string;
  hashtags?: string[];
  editable?: boolean;
  onChange?: (caption: string, hashtags: string[]) => void;
  className?: string;
}

function normalizeTags(raw: string[] | undefined): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw || []) {
    const clean = item.trim().replace(/\s+/g, "");
    if (!clean) continue;
    const tag = clean.startsWith("#") ? clean : `#${clean}`;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  return out;
}

function parseTagsInput(raw: string): string[] {
  return normalizeTags(raw.split(/[\s,]+/));
}

export function CaptionHashtagsBox({
  caption = "",
  hashtags,
  editable = false,
  onChange,
  className,
}: CaptionHashtagsBoxProps) {
  const cleanCaption = caption.trim();
  const cleanTags = normalizeTags(hashtags);
  const [tagsDraft, setTagsDraft] = useState(cleanTags.join(" "));

  useEffect(() => {
    setTagsDraft(cleanTags.join(" "));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cleanTags.join(" ")]);

  if (!editable && !cleanCaption && cleanTags.length === 0) {
    return null;
  }

  async function handleCopy() {
    const text = [caption.trim(), cleanTags.join(" ")].filter(Boolean).join("\n\n");
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Đã copy Caption & Hashtags");
    } catch {
      toast.error("Không copy được Caption & Hashtags");
    }
  }

  return (
    <Card className={cn("bg-muted/30", className)}>
      <CardContent className="p-3 space-y-2 text-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="font-medium flex items-center gap-1.5 text-foreground">
            <Hash className="h-3.5 w-3.5 text-primary" />
            <span>Caption &amp; Hashtags đăng TikTok</span>
          </div>
          <Button
            size="xs"
            variant="outline"
            onClick={handleCopy}
            disabled={!cleanCaption && cleanTags.length === 0}
          >
            <Copy className="h-3 w-3" /> Copy
          </Button>
        </div>

        {editable && onChange ? (
          <div className="space-y-2">
            <Textarea
              rows={2}
              value={caption}
              onChange={(e) => onChange(e.target.value, cleanTags)}
              placeholder="Caption ngắn 1-2 dòng kèm câu hỏi mở kéo bình luận..."
              className="text-xs resize-none bg-background"
            />
            <Input
              value={tagsDraft}
              onChange={(e) => {
                setTagsDraft(e.target.value);
                onChange(caption, parseTagsInput(e.target.value));
              }}
              placeholder="#tag1 #tag2 #tag3 (3-5 hashtag đúng chủ đề)"
              className="h-8 text-xs bg-background"
            />
          </div>
        ) : (
          <div className="space-y-2">
            {cleanCaption && <p className="whitespace-pre-line text-foreground leading-relaxed">{cleanCaption}</p>}
            {cleanTags.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {cleanTags.map((tag) => (
                  <Badge key={tag} variant="secondary" className="text-[11px] font-normal">
                    {tag}
                  </Badge>
                ))}
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
