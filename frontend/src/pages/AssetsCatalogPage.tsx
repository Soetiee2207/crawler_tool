import { useMemo, useRef, useState } from "react";
import { Download, Loader2, RefreshCw, Save, Sparkles, Volume2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api, materialFileUrl, materialThumbUrl } from "@/lib/api";
import type { AssetCatalog, BgmMood, VoiceInfo } from "@/types";

interface AssetsCatalogPageProps {
  catalog: AssetCatalog | null;
  onCatalogUpdated: (c: AssetCatalog) => void;
  voices: VoiceInfo[];
  onCrawlStarted?: () => void;
}

export function AssetsCatalogPage({ catalog, onCatalogUpdated, voices, onCrawlStarted }: AssetsCatalogPageProps) {
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [rescanning, setRescanning] = useState(false);
  const [crawlOpen, setCrawlOpen] = useState(false);
  const [crawling, setCrawling] = useState(false);
  const [msOpts, setMsOpts] = useState({
    sort: "trending",
    category: "",
    query: "",
    limit: 20,
    pages: 3,
    max_duration: 10,
    min_upvotes: 0,
    auto_tag_ai: true,
  });
  const [aaOpts, setAaOpts] = useState({
    country: "vn",
    view: "trending",
    query: "",
    limit: 30,
    pages: 3,
    max_duration: 5,
    min_favorites: 0,
    sfx_category_filter: "all",
    auto_tag_ai: true,
  });
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const q = search.trim().toLowerCase();

  const filteredMemes = useMemo(() => {
    if (!catalog) return [];
    if (!q) return catalog.memes;
    return catalog.memes.filter(
      (m) => m.file_path.toLowerCase().includes(q) || m.context.toLowerCase().includes(q)
    );
  }, [catalog, q]);

  const filteredSfx = useMemo(() => {
    if (!catalog) return [];
    if (!q) return catalog.sfx;
    return catalog.sfx.filter(
      (s) => s.file_path.toLowerCase().includes(q) || s.context.toLowerCase().includes(q)
    );
  }, [catalog, q]);

  if (!catalog) {
    return <div className="py-12 text-center text-xs text-muted-foreground">Đang tải tài nguyên...</div>;
  }

  function playAudio(kind: "sfx" | "music", path: string) {
    if (!audioRef.current) audioRef.current = new Audio();
    const a = audioRef.current;
    a.pause();
    a.src = materialFileUrl(kind, path);
    a.play().catch(() => {});
  }

  async function handleSave() {
    if (!catalog) return;
    setSaving(true);
    try {
      const saved = await api.saveCatalog(catalog);
      onCatalogUpdated(saved);
      toast.success("Đã lưu assets_catalog.json");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleRescan() {
    setRescanning(true);
    try {
      const fresh = await api.rescanCatalog();
      onCatalogUpdated(fresh);
      toast.success(`Đã quét: ${fresh.memes.length} memes, ${fresh.sfx.length} sfx, ${fresh.bgm.length} bgm`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setRescanning(false);
    }
  }

  async function handleCrawlMemes() {
    setCrawling(true);
    try {
      await api.crawlMemescreens(msOpts);
      toast.success("Đã đưa tác vụ crawl Meme vào hàng đợi");
      setCrawlOpen(false);
      onCrawlStarted?.();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setCrawling(false);
    }
  }

  async function handleCrawlSfx() {
    setCrawling(true);
    try {
      await api.crawlAudibleatlas(aaOpts);
      toast.success("Đã đưa tác vụ crawl SFX vào hàng đợi");
      setCrawlOpen(false);
      onCrawlStarted?.();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setCrawling(false);
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="p-3 flex flex-wrap items-center gap-3">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Lọc nhanh theo tên hoặc context..."
            className="h-8 w-64 text-xs"
          />
          <div className="flex items-center gap-1.5">
            <Badge variant="secondary">{catalog.memes.length} Meme</Badge>
            <Badge variant="secondary">{catalog.sfx.length} SFX</Badge>
            <Badge variant="secondary">{catalog.bgm.length} BGM</Badge>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => setCrawlOpen(true)}>
              <Download className="h-3.5 w-3.5" />
              Crawl thêm
            </Button>
            <Button size="sm" variant="outline" onClick={handleRescan} disabled={rescanning}>
              <RefreshCw className={`h-3.5 w-3.5 ${rescanning ? "animate-spin" : ""}`} />
              Quét thư mục
            </Button>
            <Button size="sm" onClick={handleSave} disabled={saving}>
              <Save className="h-3.5 w-3.5" />
              Lưu catalog
            </Button>
          </div>
        </CardContent>
      </Card>

      <Dialog open={crawlOpen} onOpenChange={setCrawlOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-base">Crawl thêm tài nguyên & AI gắn nhãn</DialogTitle>
          </DialogHeader>
          <Tabs defaultValue="ms" className="mt-1">
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="ms">Meme (memescreens)</TabsTrigger>
              <TabsTrigger value="aa">SFX (audibleatlas)</TabsTrigger>
            </TabsList>

            <TabsContent value="ms" className="space-y-3 pt-2 text-xs">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-muted-foreground">Sắp xếp</label>
                  <NativeSelect
                    value={msOpts.sort}
                    onChange={(e) => setMsOpts({ ...msOpts, sort: e.target.value })}
                    className="mt-1 h-8 text-xs"
                  >
                    <option value="trending">Thịnh hành (trending)</option>
                    <option value="popular">Phổ biến (popular)</option>
                    <option value="newest">Mới nhất (newest)</option>
                  </NativeSelect>
                </div>
                <div>
                  <label className="text-muted-foreground">Nhóm (Category)</label>
                  <NativeSelect
                    value={msOpts.category}
                    onChange={(e) => setMsOpts({ ...msOpts, category: e.target.value })}
                    className="mt-1 h-8 text-xs"
                  >
                    <option value="">Tất cả</option>
                    <option value="Funny">Funny</option>
                    <option value="Reactions">Reactions</option>
                    <option value="Effects">Effects</option>
                    <option value="Animals">Animals</option>
                    <option value="People">People</option>
                    <option value="Gaming">Gaming</option>
                  </NativeSelect>
                </div>
                <div className="col-span-2">
                  <label className="text-muted-foreground">Từ khóa tìm kiếm (tùy chọn)</label>
                  <Input
                    value={msOpts.query}
                    onChange={(e) => setMsOpts({ ...msOpts, query: e.target.value })}
                    placeholder="cat, laugh, shock..."
                    className="mt-1 h-8 text-xs"
                  />
                </div>
                <div>
                  <label className="text-muted-foreground">Số lượng tối đa</label>
                  <Input
                    type="number"
                    min={1}
                    max={100}
                    value={msOpts.limit}
                    onChange={(e) => setMsOpts({ ...msOpts, limit: Number(e.target.value) || 20 })}
                    className="mt-1 h-8 text-xs"
                  />
                </div>
                <div>
                  <label className="text-muted-foreground">Max giây</label>
                  <Input
                    type="number"
                    min={1}
                    max={30}
                    step={0.5}
                    value={msOpts.max_duration}
                    onChange={(e) => setMsOpts({ ...msOpts, max_duration: Number(e.target.value) || 10 })}
                    className="mt-1 h-8 text-xs"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between rounded-md border px-3 py-2">
                <span className="flex items-center gap-1.5 font-medium">
                  <Sparkles className="h-3.5 w-3.5 text-amber-500" /> AI tự gắn context tiếng Việt
                </span>
                <Switch
                  checked={msOpts.auto_tag_ai}
                  onCheckedChange={(v) => setMsOpts({ ...msOpts, auto_tag_ai: v })}
                />
              </div>
              <Button className="w-full" size="sm" onClick={handleCrawlMemes} disabled={crawling}>
                {crawling ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                Bắt đầu crawl Meme
              </Button>
            </TabsContent>

            <TabsContent value="aa" className="space-y-3 pt-2 text-xs">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-muted-foreground">Khu vực</label>
                  <NativeSelect
                    value={aaOpts.country}
                    onChange={(e) => setAaOpts({ ...aaOpts, country: e.target.value })}
                    className="mt-1 h-8 text-xs"
                  >
                    <option value="vn">Việt Nam (vn)</option>
                    <option value="us">Mỹ (us)</option>
                    <option value="global">Toàn cầu</option>
                  </NativeSelect>
                </div>
                <div>
                  <label className="text-muted-foreground">Loại SFX</label>
                  <NativeSelect
                    value={aaOpts.sfx_category_filter}
                    onChange={(e) => setAaOpts({ ...aaOpts, sfx_category_filter: e.target.value })}
                    className="mt-1 h-8 text-xs"
                  >
                    <option value="all">Tất cả</option>
                    <option value="reaction">Reaction (cuối câu)</option>
                    <option value="transition">Transition (chuyển cảnh)</option>
                  </NativeSelect>
                </div>
                <div className="col-span-2">
                  <label className="text-muted-foreground">Từ khóa tìm kiếm (tùy chọn)</label>
                  <Input
                    value={aaOpts.query}
                    onChange={(e) => setAaOpts({ ...aaOpts, query: e.target.value })}
                    placeholder="boom, bruh, pop..."
                    className="mt-1 h-8 text-xs"
                  />
                </div>
                <div>
                  <label className="text-muted-foreground">Số lượng tối đa</label>
                  <Input
                    type="number"
                    min={1}
                    max={150}
                    value={aaOpts.limit}
                    onChange={(e) => setAaOpts({ ...aaOpts, limit: Number(e.target.value) || 30 })}
                    className="mt-1 h-8 text-xs"
                  />
                </div>
                <div>
                  <label className="text-muted-foreground">Max giây</label>
                  <Input
                    type="number"
                    min={0.5}
                    max={15}
                    step={0.5}
                    value={aaOpts.max_duration}
                    onChange={(e) => setAaOpts({ ...aaOpts, max_duration: Number(e.target.value) || 5 })}
                    className="mt-1 h-8 text-xs"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between rounded-md border px-3 py-2">
                <span className="flex items-center gap-1.5 font-medium">
                  <Sparkles className="h-3.5 w-3.5 text-amber-500" /> AI tự gắn context tiếng Việt
                </span>
                <Switch
                  checked={aaOpts.auto_tag_ai}
                  onCheckedChange={(v) => setAaOpts({ ...aaOpts, auto_tag_ai: v })}
                />
              </div>
              <Button className="w-full" size="sm" onClick={handleCrawlSfx} disabled={crawling}>
                {crawling ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                Bắt đầu crawl SFX
              </Button>
            </TabsContent>
          </Tabs>
        </DialogContent>
      </Dialog>

      <Tabs defaultValue="memes">
        <TabsList>
          <TabsTrigger value="memes">Memes ({filteredMemes.length})</TabsTrigger>
          <TabsTrigger value="sfx">SFX ({filteredSfx.length})</TabsTrigger>
          <TabsTrigger value="bgm">Nhạc nền ({catalog.bgm.length})</TabsTrigger>
          <TabsTrigger value="voices">Giọng đọc ({Object.keys(catalog.voices).length})</TabsTrigger>
        </TabsList>

        <TabsContent value="memes">
          <Card>
            <div className="divide-y">
              {filteredMemes.map((m) => (
                <div key={m.id} className="grid grid-cols-12 items-center gap-3 p-2.5 text-xs">
                  <div className="col-span-4 flex items-center gap-2.5 min-w-0">
                    <img
                      src={materialThumbUrl("memes", m.file_path)}
                      alt=""
                      className="h-10 w-10 rounded object-cover bg-zinc-100 dark:bg-zinc-800 shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium truncate">{m.file_path.split("/").pop()}</span>
                        {m.quality_flag === "opaque_box" && (
                          <Badge variant="warning" className="px-1.5 py-0 text-[10px]">Nền thô</Badge>
                        )}
                        <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                          {m.has_audio ? "Có tiếng" : "Im lặng"}
                        </Badge>
                      </div>
                      <div className="text-[11px] text-muted-foreground truncate">{m.id}</div>
                    </div>
                  </div>
                  <div className="col-span-6">
                    <Input
                      value={m.context}
                      onChange={(e) => {
                        const memes = catalog.memes.map((x) =>
                          x.id === m.id ? { ...x, context: e.target.value } : x
                        );
                        onCatalogUpdated({ ...catalog, memes });
                      }}
                      placeholder="Ngữ cảnh dùng (vd: sốc, cà khịa, khóc thét...)"
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="col-span-2 flex items-center gap-1.5">
                    <Input
                      type="number"
                      min={1}
                      max={6}
                      step={0.5}
                      value={m.default_duration}
                      onChange={(e) => {
                        const memes = catalog.memes.map((x) =>
                          x.id === m.id ? { ...x, default_duration: Number(e.target.value) || 3 } : x
                        );
                        onCatalogUpdated({ ...catalog, memes });
                      }}
                      className="h-8 text-xs"
                    />
                    <span className="text-muted-foreground">s</span>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </TabsContent>

        <TabsContent value="sfx">
          <Card>
            <div className="divide-y">
              {filteredSfx.map((s) => (
                <div key={s.id} className="grid grid-cols-12 items-center gap-3 p-2.5 text-xs">
                  <div className="col-span-5 flex items-center gap-2 min-w-0">
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7 shrink-0"
                      onClick={() => playAudio("sfx", s.file_path)}
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                    </Button>
                    <div className="min-w-0">
                      <div className="font-medium truncate">{s.file_path.split("/").pop()?.split("__")[0]}</div>
                      <div className="text-[11px] text-muted-foreground truncate">{s.id}</div>
                    </div>
                  </div>
                  <div className="col-span-5">
                    <Input
                      value={s.context}
                      onChange={(e) => {
                        const sfx = catalog.sfx.map((x) =>
                          x.id === s.id ? { ...x, context: e.target.value } : x
                        );
                        onCatalogUpdated({ ...catalog, sfx });
                      }}
                      placeholder="Ngữ cảnh SFX..."
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="col-span-2">
                    <NativeSelect
                      value={s.category || "reaction"}
                      onChange={(e) => {
                        const sfx = catalog.sfx.map((x) =>
                          x.id === s.id
                            ? { ...x, category: e.target.value as "transition" | "reaction" }
                            : x
                        );
                        onCatalogUpdated({ ...catalog, sfx });
                      }}
                      className="h-8 text-xs"
                    >
                      <option value="reaction">reaction</option>
                      <option value="transition">transition</option>
                    </NativeSelect>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </TabsContent>

        <TabsContent value="bgm">
          <Card>
            <div className="divide-y">
              {catalog.bgm.map((b) => (
                <div key={b.id} className="grid grid-cols-12 items-center gap-3 p-2.5 text-xs">
                  <div className="col-span-8 flex items-center gap-2 min-w-0">
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7 shrink-0"
                      onClick={() => playAudio("music", b.file_path)}
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                    </Button>
                    <div className="min-w-0">
                      <div className="font-medium truncate">{b.file_path}</div>
                      <div className="text-[11px] text-muted-foreground">{b.id}</div>
                    </div>
                  </div>
                  <div className="col-span-4">
                    <NativeSelect
                      value={b.mood}
                      onChange={(e) => {
                        const bgm = catalog.bgm.map((x) =>
                          x.id === b.id ? { ...x, mood: e.target.value as BgmMood } : x
                        );
                        onCatalogUpdated({ ...catalog, bgm });
                      }}
                      className="h-8 text-xs"
                    >
                      <option value="funny_upbeat">funny_upbeat</option>
                      <option value="drama_tension">drama_tension</option>
                      <option value="chill">chill</option>
                      <option value="sad">sad</option>
                    </NativeSelect>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </TabsContent>

        <TabsContent value="voices">
          <Card>
            <div className="divide-y">
              {Object.entries(catalog.voices).map(([roleKey, info]) => (
                <div key={roleKey} className="grid grid-cols-12 items-center gap-3 p-3 text-xs">
                  <div className="col-span-4">
                    <div className="font-medium">{roleKey}</div>
                    <div className="text-[11px] text-muted-foreground">{info.role}</div>
                  </div>
                  <div className="col-span-3">
                    <NativeSelect
                      value={info.gender}
                      onChange={(e) => {
                        const nextVoices = {
                          ...catalog.voices,
                          [roleKey]: { ...info, gender: e.target.value as "male" | "female" },
                        };
                        onCatalogUpdated({ ...catalog, voices: nextVoices });
                      }}
                      className="h-8 text-xs"
                    >
                      <option value="male">Nam</option>
                      <option value="female">Nữ</option>
                    </NativeSelect>
                  </div>
                  <div className="col-span-5">
                    <NativeSelect
                      value={info.voice_id}
                      onChange={(e) => {
                        const nextVoices = {
                          ...catalog.voices,
                          [roleKey]: { ...info, voice_id: e.target.value },
                        };
                        onCatalogUpdated({ ...catalog, voices: nextVoices });
                      }}
                      className="h-8 text-xs"
                    >
                      {voices.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
