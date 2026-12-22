import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Play, Plus, SlidersHorizontal, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { InfoTip } from "@/components/ui/tooltip";
import { api } from "@/lib/api";

interface CrawlPageProps {
  onCrawlStarted: () => void;
}

function formatRelative(iso?: string): string {
  if (!iso) return "Chưa crawl";
  const d = new Date(iso.endsWith("Z") ? iso : `${iso}Z`);
  if (Number.isNaN(d.getTime())) return iso;
  const mins = Math.floor((Date.now() - d.getTime()) / 60000);
  if (mins < 2) return "Vừa xong";
  if (mins < 60) return `${mins} phút trước`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} giờ trước`;
  return `${Math.floor(hrs / 24)} ngày trước`;
}

export function CrawlPage({ onCrawlStarted }: CrawlPageProps) {
  const [keywords, setKeywords] = useState("");
  const [urls, setUrls] = useState("");
  const [users, setUsers] = useState("");
  const [advancedOpen, setAdvancedOpen] = useState(false);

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
  const [sources, setSources] = useState<{ username: string; last_crawled?: string; posts?: number }[]>([]);
  const [suggested, setSuggested] = useState<{ username: string; posts: number }[]>([]);
  const [kwSuggestions, setKwSuggestions] = useState<{ word: string; count: number }[]>([]);
  const [deleteSource, setDeleteSource] = useState<string | null>(null);

  const kwList = useMemo(() => keywords.split("\n").map((s) => s.trim()).filter(Boolean), [keywords]);
  const urlList = useMemo(() => urls.split("\n").map((s) => s.trim()).filter(Boolean), [urls]);
  const userList = useMemo(() => users.split("\n").map((s) => s.trim()).filter(Boolean), [users]);
  const totalTargets = kwList.length + urlList.length + userList.length;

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
    api.getKeywords().then((res) => setKwSuggestions(res.slice(0, 16))).catch(() => {});
  }, []);

  async function runCrawl(overrideUsers?: string[]) {
    const body = {
      keywords: overrideUsers ? [] : kwList,
      urls: overrideUsers ? [] : urlList,
      users: overrideUsers || userList,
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
      toast.success(`Đã xóa @${username}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setDeleteSource(null);
    }
  }

  function appendUser(username: string) {
    const existing = new Set(userList.map((s) => s.replace(/^@/, "")));
    if (existing.has(username)) return;
    setUsers((prev) => (prev.trim() ? `${prev.trim()}\n@${username}` : `@${username}`));
  }

  function appendKeyword(word: string) {
    if (kwList.includes(word)) return;
    setKeywords((prev) => (prev.trim() ? `${prev.trim()}\n${word}` : word));
  }

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <Card className="lg:col-span-7">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-1.5">
            Thu thập bài Threads
            <InfoTip text="Có thể nhập nhiều tab cùng lúc (Link bài + @user + Từ khóa), mỗi dòng 1 mục." />
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <Tabs defaultValue="urls">
            <TabsList className="grid w-full grid-cols-3">
              <TabsTrigger value="urls">
                Link bài {urlList.length > 0 && <Badge variant="secondary" className="ml-1.5 px-1 py-0 text-[10px]">{urlList.length}</Badge>}
              </TabsTrigger>
              <TabsTrigger value="users">
                Tài khoản {userList.length > 0 && <Badge variant="secondary" className="ml-1.5 px-1 py-0 text-[10px]">{userList.length}</Badge>}
              </TabsTrigger>
              <TabsTrigger value="keywords">
                Từ khóa {kwList.length > 0 && <Badge variant="secondary" className="ml-1.5 px-1 py-0 text-[10px]">{kwList.length}</Badge>}
              </TabsTrigger>
            </TabsList>

            <TabsContent value="urls" className="pt-2">
              <Textarea
                rows={6}
                value={urls}
                onChange={(e) => setUrls(e.target.value)}
                placeholder={"https://www.threads.com/@user/post/...\n(mỗi dòng 1 link bài)"}
                className="text-xs"
              />
            </TabsContent>

            <TabsContent value="users" className="pt-2">
              <Textarea
                rows={6}
                value={users}
                onChange={(e) => setUsers(e.target.value)}
                placeholder={"@ten_user_1\n@ten_user_2"}
                className="text-xs"
              />
            </TabsContent>

            <TabsContent value="keywords" className="pt-2 space-y-2.5">
              <Textarea
                rows={4}
                value={keywords}
                onChange={(e) => setKeywords(e.target.value)}
                placeholder={"chuyện công sở\n#haihuoc"}
                className="text-xs"
              />
              {kwSuggestions.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[11px] font-medium text-muted-foreground">Gợi ý từ kho bài</div>
                  <div className="flex flex-wrap gap-1.5">
                    {kwSuggestions.map((k) => (
                      <Badge
                        key={k.word}
                        variant="outline"
                        className="cursor-pointer hover:bg-accent"
                        onClick={() => appendKeyword(k.word)}
                      >
                        + {k.word} ({k.count})
                      </Badge>
                    ))}
                  </div>
                </div>
              )}
            </TabsContent>
          </Tabs>

          {/* Collapsible Advanced Filters */}
          <div className="rounded-lg border">
            <button
              type="button"
              onClick={() => setAdvancedOpen((o) => !o)}
              className="w-full flex items-center justify-between px-3 py-2 text-xs hover:bg-muted/50 cursor-pointer"
            >
              <span className="flex items-center gap-1.5 font-medium">
                <SlidersHorizontal className="h-3.5 w-3.5 text-muted-foreground" />
                Bộ lọc &amp; Tùy chọn nâng cao
              </span>
              <span className="flex items-center gap-2 text-[11px] text-muted-foreground">
                <span>
                  {limit} bài · {replies} cmt · {maxAge || "∞"} ngày{clean ? " · Lọc rác" : ""}
                </span>
                {advancedOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              </span>
            </button>

            {advancedOpen && (
              <div className="p-3 pt-2 border-t space-y-3 text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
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
                <div className="flex flex-wrap items-center gap-4 pt-1">
                  <label className="flex items-center gap-2"><Switch checked={clean} onCheckedChange={setClean} /><span>Lọc bài rác</span></label>
                  <label className="flex items-center gap-2"><Switch checked={media} onCheckedChange={setMedia} /><span>Tải media</span></label>
                  <label className="flex items-center gap-2"><Switch checked={refreshReplies} onCheckedChange={setRefreshReplies} /><span>Crawl lại cmt cũ</span></label>
                  <label className="flex items-center gap-2"><Switch checked={showBrowser} onCheckedChange={setShowBrowser} /><span>Hiện trình duyệt</span></label>
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-end">
            <Button onClick={() => runCrawl()} disabled={totalTargets === 0}>
              <Play className="h-4 w-4" /> Bắt đầu crawl {totalTargets > 0 ? `(${totalTargets} mục)` : ""}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className="lg:col-span-5">
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle>Tài khoản nguồn ({sources.length})</CardTitle>
          <Button
            size="xs"
            disabled={sources.length === 0}
            onClick={() => runCrawl(sources.map((s) => `@${s.username}`))}
          >
            <Play className="h-3 w-3" /> Crawl tất cả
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

          <div className="divide-y rounded-md border max-h-72 overflow-y-auto">
            {sources.length === 0 ? (
              <div className="p-4 text-center text-xs text-muted-foreground">Chưa có nguồn nào</div>
            ) : (
              sources.map((s) => (
                <div key={s.username} className="flex items-center justify-between px-3 py-2 text-xs gap-2">
                  <button
                    type="button"
                    onClick={() => appendUser(s.username)}
                    className="font-medium hover:text-primary cursor-pointer truncate text-left"
                  >
                    @{s.username}
                  </button>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] text-muted-foreground">{formatRelative(s.last_crawled)}</span>
                    <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => setDeleteSource(s.username)}>
                      <Trash2 className="h-3 w-3 text-muted-foreground hover:text-destructive" />
                    </Button>
                  </div>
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

      <ConfirmDialog
        open={!!deleteSource}
        onOpenChange={(o) => !o && setDeleteSource(null)}
        title={`Xóa nguồn @${deleteSource}?`}
        description="Các bài đã crawl trong Kho bài vẫn được giữ nguyên."
        confirmLabel="Xóa"
        onConfirm={() => {
          if (deleteSource) return handleRemoveSource(deleteSource);
        }}
      />
    </div>
  );
}
