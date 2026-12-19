import { useEffect, useState } from "react";
import { Loader2, MessageSquare, Sparkles, Star, Trash2, CheckSquare, Square, Film } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { api } from "@/lib/api";
import { fmtCount } from "@/lib/utils";
import type { Project, ThreadPost } from "@/types";

interface LibraryPageProps {
  onAiCreated: (project: Project) => void;
  onManualCreate: (codes: string[]) => void;
}

export function LibraryPage({ onAiCreated, onManualCreate }: LibraryPageProps) {
  const [queries, setQueries] = useState<{ query: string; count: number }[]>([]);
  const [posts, setPosts] = useState<ThreadPost[]>([]);
  const [total, setTotal] = useState(0);
  const [starredCount, setStarredCount] = useState(0);
  const [filterQuery, setFilterQuery] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("hot");
  const [onlyStarred, setOnlyStarred] = useState(false);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [aiBusyCode, setAiBusyCode] = useState<string | null>(null);
  const [detailPost, setDetailPost] = useState<ThreadPost | null>(null);

  async function loadQueries() {
    try {
      setQueries(await api.getQueries());
    } catch {
      // ignore
    }
  }

  async function loadPosts(reset = true) {
    setLoading(true);
    const nextOffset = reset ? 0 : offset;
    try {
      const params = new URLSearchParams({ sort, limit: "24", offset: String(nextOffset) });
      if (filterQuery) params.set("query", filterQuery);
      if (search.trim()) params.set("q", search.trim());
      if (onlyStarred) params.set("starred", "true");
      const res = await api.getPosts(params);
      setPosts(reset ? res.items : [...posts, ...res.items]);
      setTotal(res.total);
      setStarredCount(res.starred);
      setOffset(nextOffset + res.items.length);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadQueries();
  }, []);

  useEffect(() => {
    const t = setTimeout(() => loadPosts(true), 150);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterQuery, search, sort, onlyStarred]);

  async function handleAiDirect(code: string) {
    setAiBusyCode(code);
    try {
      const res = await api.aiDirect({ post_code: code });
      onAiCreated(res.project);
      const visCount = res.stats.vision_images_sent || 0;
      const visNote = visCount > 0 ? ` • AI đã xem ${visCount} ảnh` : "";
      toast.success(`Đã dựng kịch bản AI (${res.stats.word_count} từ${visNote})`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setAiBusyCode(null);
    }
  }

  async function handleStar(p: ThreadPost) {
    try {
      const res = await api.starPost(p.code, !p.starred);
      setStarredCount(res.starred);
      setPosts((prev) => prev.map((x) => (x.code === p.code ? { ...x, starred: !p.starred } : x)));
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function handleDelete(code: string) {
    try {
      await api.deletePost(code);
      setPosts((prev) => prev.filter((x) => x.code !== code));
      setTotal((t) => Math.max(0, t - 1));
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function handleClearAll() {
    if (!confirm("Xóa toàn bộ bài chưa gắn sao?")) return;
    try {
      const res = await api.deleteUnstarredPosts();
      toast.success(`Đã xóa ${res.deleted} bài`);
      loadPosts(true);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function openDetail(code: string) {
    try {
      setDetailPost(await api.getPost(code));
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  function togglePick(code: string) {
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="p-3 flex flex-wrap items-center gap-2.5">
          <NativeSelect value={filterQuery} onChange={(e) => setFilterQuery(e.target.value)} className="h-8 w-44 text-xs">
            <option value="">Tất cả nguồn</option>
            {queries.map((q) => (
              <option key={q.query} value={q.query}>
                {q.query} ({q.count})
              </option>
            ))}
          </NativeSelect>

          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm nội dung, tác giả..."
            className="h-8 w-56 text-xs"
          />

          <NativeSelect value={sort} onChange={(e) => setSort(e.target.value)} className="h-8 w-40 text-xs">
            <option value="hot">Đang hot</option>
            <option value="likes">Nhiều like</option>
            <option value="replies">Nhiều bình luận</option>
            <option value="newest">Mới đăng</option>
            <option value="crawled">Mới crawl</option>
          </NativeSelect>

          <Button
            size="sm"
            variant={onlyStarred ? "default" : "outline"}
            onClick={() => setOnlyStarred((v) => !v)}
          >
            <Star className="h-3.5 w-3.5" /> Yêu thích ({starredCount})
          </Button>

          <Badge variant="secondary">{total} bài</Badge>

          <div className="ml-auto flex items-center gap-2">
            {picked.size > 0 && (
              <Button size="sm" variant="outline" onClick={() => onManualCreate([...picked])}>
                <Film className="h-3.5 w-3.5" /> Timeline ({picked.size})
              </Button>
            )}
            <Button size="sm" variant="ghost" className="text-destructive" onClick={handleClearAll}>
              <Trash2 className="h-3.5 w-3.5" /> Dọn kho
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        {posts.map((p) => {
          const isPicked = picked.has(p.code);
          const busy = aiBusyCode === p.code;
          return (
            <Card key={p.code} className="flex flex-col justify-between">
              <CardContent className="p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {p.avatar_src ? (
                      <img src={p.avatar_src} alt="" className="h-7 w-7 rounded-full object-cover shrink-0" />
                    ) : (
                      <div className="h-7 w-7 rounded-full bg-muted flex items-center justify-center text-xs font-semibold shrink-0">
                        {p.username[0]?.toUpperCase()}
                      </div>
                    )}
                    <span className="text-xs font-semibold truncate">@{p.username}</span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleStar(p)}
                      className={`p-1 rounded hover:bg-accent cursor-pointer ${
                        p.starred ? "text-amber-500" : "text-muted-foreground"
                      }`}
                    >
                      <Star className="h-3.5 w-3.5" fill={p.starred ? "currentColor" : "none"} />
                    </button>
                    <button
                      type="button"
                      onClick={() => togglePick(p.code)}
                      className="p-1 rounded hover:bg-accent text-muted-foreground cursor-pointer"
                      title="Chọn vào Timeline thủ công"
                    >
                      {isPicked ? <CheckSquare className="h-3.5 w-3.5 text-primary" /> : <Square className="h-3.5 w-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(p.code)}
                      className="p-1 rounded hover:bg-accent text-muted-foreground hover:text-destructive cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <p
                  className="text-xs leading-relaxed line-clamp-4 cursor-pointer hover:text-foreground/80"
                  onClick={() => openDetail(p.code)}
                >
                  {p.text || "(Chỉ có media)"}
                </p>

                {p.media.some((m) => m.src) && (
                  <div className="flex gap-1.5 overflow-hidden rounded-md">
                    {p.media
                      .filter((m) => m.src)
                      .slice(0, 2)
                      .map((m, idx) =>
                        m.type === "video" ? (
                          <video key={idx} src={m.src!} className="h-20 w-24 rounded object-cover bg-muted" muted />
                        ) : (
                          <img key={idx} src={m.src!} alt="" className="h-20 w-24 rounded object-cover bg-muted" />
                        )
                      )}
                  </div>
                )}

                <div className="flex items-center justify-between pt-1 border-t">
                  <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                    <span>♥ {fmtCount(p.like_count)}</span>
                    <span>·</span>
                    <button
                      type="button"
                      onClick={() => openDetail(p.code)}
                      className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer"
                    >
                      <MessageSquare className="h-3 w-3" /> {fmtCount(p.reply_count)}
                    </button>
                  </div>
                  <Button size="xs" onClick={() => handleAiDirect(p.code)} disabled={busy}>
                    {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                    AI Dựng
                  </Button>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {posts.length < total && (
        <div className="flex justify-center pt-2">
          <Button variant="outline" size="sm" onClick={() => loadPosts(false)} disabled={loading}>
            {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Tải thêm
          </Button>
        </div>
      )}

      <Dialog open={!!detailPost} onOpenChange={(o) => !o && setDetailPost(null)}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>@{detailPost?.username}</DialogTitle>
          </DialogHeader>
          {detailPost && (
            <div className="space-y-3 text-xs">
              <p className="whitespace-pre-wrap leading-relaxed">{detailPost.text}</p>
              <div className="flex justify-end">
                <Button
                  size="sm"
                  onClick={() => {
                    const code = detailPost.code;
                    setDetailPost(null);
                    handleAiDirect(code);
                  }}
                >
                  <Sparkles className="h-3.5 w-3.5" /> AI Dựng kịch bản
                </Button>
              </div>
              <div className="border-t pt-3 space-y-2 max-h-72 overflow-y-auto">
                <div className="font-semibold text-muted-foreground">
                  Bình luận ({detailPost.replies?.length || 0})
                </div>
                {(detailPost.replies || []).map((r) => {
                  const isAuthor = r.username.toLowerCase() === detailPost.username.toLowerCase();
                  return (
                    <div
                      key={r.code}
                      className={`rounded-md bg-muted/60 p-2 space-y-1.5 ${isAuthor ? "opacity-60" : ""}`}
                    >
                      <div className="flex items-center justify-between font-medium">
                        <span className="flex items-center gap-1.5">
                          @{r.username}
                          {isAuthor && <Badge variant="outline" className="px-1 py-0 text-[10px]">Chủ tus (bỏ qua khi AI dựng)</Badge>}
                        </span>
                        <span className="text-muted-foreground">♥ {fmtCount(r.like_count)}</span>
                      </div>
                      {r.text && <p>{r.text}</p>}
                      {r.media?.some((m) => m.src) && (
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {r.media
                            .filter((m) => m.src)
                            .map((m, idx) =>
                              m.type === "video" ? (
                                <video key={idx} src={m.src!} controls className="max-h-36 rounded bg-black" />
                              ) : (
                                <img key={idx} src={m.src!} alt="" className="max-h-36 rounded object-contain bg-muted" />
                              )
                            )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
