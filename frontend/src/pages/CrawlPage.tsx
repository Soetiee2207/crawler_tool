import { useEffect, useState } from "react";
import { Plus, Play, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { InfoTip } from "@/components/ui/tooltip";
import { api } from "@/lib/api";

interface CrawlPageProps {
  onCrawlStarted: () => void;
}

export function CrawlPage({ onCrawlStarted }: CrawlPageProps) {
  const [keywords, setKeywords] = useState("");
  const [urls, setUrls] = useState("");
  const [users, setUsers] = useState("");
  const [limit, setLimit] = useState(20);
  const [replies, setReplies] = useState(25);
  const [branches, setBranches] = useState(3);
  const [expandPages, setExpandPages] = useState(60);
  const [maxAge, setMaxAge] = useState(30);
  const [minLikes, setMinLikes] = useState(0);
  const [minReplies, setMinReplies] = useState(1);
  const [clean, setClean] = useState(true);
  const [media, setMedia] = useState(true);
  const [refreshReplies, setRefreshReplies] = useState(true);
  const [showBrowser, setShowBrowser] = useState(false);

  const [sourceInput, setSourceInput] = useState("");
  const [sources, setSources] = useState<{ username: string; last_crawled?: string }[]>([]);
  const [suggested, setSuggested] = useState<{ username: string; posts: number }[]>([]);

  async function loadSources() {
    try {
      const res = await api.getSources();
      setSources(res.sources);
      setSuggested(res.suggested);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    loadSources();
  }, []);

  async function handleStart() {
    const body = {
      keywords: keywords.split("\n").map((s) => s.trim()).filter(Boolean),
      urls: urls.split("\n").map((s) => s.trim()).filter(Boolean),
      users: users.split("\n").map((s) => s.trim()).filter(Boolean),
      limit,
      replies,
      branches,
      expand_pages: expandPages,
      max_age_days: maxAge,
      min_likes: minLikes,
      min_replies: minReplies,
      clean,
      media,
      refresh_replies: refreshReplies,
      show_browser: showBrowser,
    };
    try {
      await api.startCrawl(body);
      toast.success("Đã bắt đầu crawl");
      onCrawlStarted();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function handleAddSource() {
    if (!sourceInput.trim()) return;
    try {
      await api.addSource(sourceInput.trim());
      setSourceInput("");
      loadSources();
      toast.success("Đã thêm tài khoản nguồn");
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function handleRemoveSource(username: string) {
    try {
      await api.removeSource(username);
      loadSources();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  function appendUser(username: string) {
    const existing = new Set(users.split("\n").map((s) => s.trim().replace(/^@/, "")).filter(Boolean));
    if (existing.has(username)) return;
    setUsers((prev) => (prev.trim() ? `${prev.trim()}\n@${username}` : `@${username}`));
  }

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <Card className="lg:col-span-7">
        <CardHeader>
          <CardTitle className="flex items-center gap-1.5">
            Thu thập bài Threads
            <InfoTip text="Dán link bài cụ thể hoặc @tài khoản (mỗi dòng 1 mục)." />
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-medium">Từ khóa / #Hashtag</label>
            <Textarea
              rows={2}
              value={keywords}
              onChange={(e) => setKeywords(e.target.value)}
              placeholder="chuyện công sở&#10;#haihuoc"
              className="text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium">Link bài viết</label>
            <Textarea
              rows={4}
              value={urls}
              onChange={(e) => setUrls(e.target.value)}
              placeholder="https://www.threads.com/@user/post/..."
              className="text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium">Tài khoản</label>
            <Textarea
              rows={3}
              value={users}
              onChange={(e) => setUsers(e.target.value)}
              placeholder="@ten_user"
              className="text-xs"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <div className="space-y-1">
              <label className="text-muted-foreground">Bài / nguồn</label>
              <Input type="number" value={limit} onChange={(e) => setLimit(+e.target.value)} className="h-8 text-xs" />
            </div>
            <div className="space-y-1">
              <label className="text-muted-foreground">Comment / bài</label>
              <Input type="number" value={replies} onChange={(e) => setReplies(+e.target.value)} className="h-8 text-xs" />
            </div>
            <div className="space-y-1">
              <label className="text-muted-foreground">Nhánh / cmt</label>
              <Input type="number" value={branches} onChange={(e) => setBranches(+e.target.value)} className="h-8 text-xs" />
            </div>
            <div className="space-y-1">
              <label className="text-muted-foreground">Trang mở nhánh</label>
              <Input type="number" value={expandPages} onChange={(e) => setExpandPages(+e.target.value)} className="h-8 text-xs" />
            </div>
            <div className="space-y-1">
              <label className="text-muted-foreground">Trong N ngày</label>
              <Input type="number" value={maxAge} onChange={(e) => setMaxAge(+e.target.value)} className="h-8 text-xs" />
            </div>
            <div className="space-y-1">
              <label className="text-muted-foreground">Min likes</label>
              <Input type="number" value={minLikes} onChange={(e) => setMinLikes(+e.target.value)} className="h-8 text-xs" />
            </div>
            <div className="space-y-1">
              <label className="text-muted-foreground">Min comments</label>
              <Input type="number" value={minReplies} onChange={(e) => setMinReplies(+e.target.value)} className="h-8 text-xs" />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 pt-1 text-xs">
            <label className="flex items-center gap-2">
              <Switch checked={clean} onCheckedChange={setClean} />
              <span>Lọc bài rác</span>
            </label>
            <label className="flex items-center gap-2">
              <Switch checked={media} onCheckedChange={setMedia} />
              <span>Tải media (bài & bình luận)</span>
            </label>
            <label className="flex items-center gap-2">
              <Switch checked={refreshReplies} onCheckedChange={setRefreshReplies} />
              <span>Crawl lại bình luận bài cũ</span>
            </label>
            <label className="flex items-center gap-2">
              <Switch checked={showBrowser} onCheckedChange={setShowBrowser} />
              <span>Hiện trình duyệt</span>
            </label>
          </div>

          <div className="flex justify-end pt-2">
            <Button onClick={handleStart}>
              <Play className="h-4 w-4" /> Bắt đầu crawl
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className="lg:col-span-5">
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle>Tài khoản nguồn</CardTitle>
          <Button
            size="xs"
            variant="outline"
            onClick={() => sources.forEach((s) => appendUser(s.username))}
          >
            + Thêm tất cả
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex gap-2">
            <Input
              value={sourceInput}
              onChange={(e) => setSourceInput(e.target.value)}
              placeholder="@ten_user"
              className="h-8 text-xs"
            />
            <Button size="sm" variant="outline" onClick={handleAddSource}>
              <Plus className="h-3.5 w-3.5" /> Thêm
            </Button>
          </div>

          <div className="divide-y rounded-md border">
            {sources.length === 0 ? (
              <div className="p-4 text-center text-xs text-muted-foreground">Chưa có nguồn nào</div>
            ) : (
              sources.map((s) => (
                <div key={s.username} className="flex items-center justify-between px-3 py-2 text-xs">
                  <button
                    type="button"
                    onClick={() => appendUser(s.username)}
                    className="font-medium hover:text-primary cursor-pointer"
                  >
                    @{s.username}
                  </button>
                  <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => handleRemoveSource(s.username)}>
                    <Trash2 className="h-3 w-3 text-muted-foreground" />
                  </Button>
                </div>
              ))
            )}
          </div>

          {suggested.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-muted-foreground">Gợi ý</div>
              <div className="flex flex-wrap gap-1.5">
                {suggested.map((s) => (
                  <Badge
                    key={s.username}
                    variant="outline"
                    className="cursor-pointer hover:bg-accent"
                    onClick={() => appendUser(s.username)}
                  >
                    @{s.username} ({s.posts})
                  </Badge>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
