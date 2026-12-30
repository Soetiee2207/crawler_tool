import { useMemo, useState } from "react";
import { Download, Loader2, Play, RefreshCw, Save, Sparkles, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { AudioPlayButton } from "@/components/shared/AudioPlayButton";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { PromptLibraryPanel } from "@/components/shared/PromptLibraryPanel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api, materialFileUrl, materialThumbUrl, type MaterialKind } from "@/lib/api";
import { fmtDur } from "@/lib/utils";
import type { AssetCatalog, BgmMood, MaterialsBundle, VoiceInfo } from "@/types";

interface AssetsCatalogPageProps {
  catalog: AssetCatalog | null;
  materials?: MaterialsBundle | null;
  onCatalogUpdated: (c: AssetCatalog) => void;
  onRefreshAssets?: () => Promise<void>;
  voices: VoiceInfo[];
  onCrawlStarted?: () => void;
  initialSubTab?: string;
  defaultPromptScope?: string;
}

type MemeFilter = "all" | "missing_context" | "opaque_box" | "has_audio";

export function AssetsCatalogPage({
  catalog,
  materials,
  onCatalogUpdated,
  onRefreshAssets,
  voices,
  onCrawlStarted,
  initialSubTab = "memes",
  defaultPromptScope = "all",
}: AssetsCatalogPageProps) {
  const [subTab, setSubTab] = useState(initialSubTab);
  const [search, setSearch] = useState("");
  const [memeFilter, setMemeFilter] = useState<MemeFilter>("all");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [rescanning, setRescanning] = useState(false);
  const [rescanConfirmOpen, setRescanConfirmOpen] = useState(false);
  const [uploading, setUploading] = useState<MaterialKind | null>(null);
  const [crawlOpen, setCrawlOpen] = useState(false);
  const [crawling, setCrawling] = useState(false);
  const [previewVideo, setPreviewVideo] = useState<{ title: string; url: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ kind: MaterialKind; path: string } | null>(null);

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

  const q = search.trim().toLowerCase();

  const filteredMemes = useMemo(() => {
    if (!catalog) return [];
    return catalog.memes.filter((m) => {
      if (q && !m.file_path.toLowerCase().includes(q) && !m.context.toLowerCase().includes(q)) return false;
      if (memeFilter === "missing_context" && m.context.trim().length > 0) return false;
      if (memeFilter === "opaque_box" && m.quality_flag !== "opaque_box") return false;
      if (memeFilter === "has_audio" && !m.has_audio) return false;
      return true;
    });
  }, [catalog, q, memeFilter]);

  const filteredSfx = useMemo(() => {
    if (!catalog) return [];
    if (!q) return catalog.sfx;
    return catalog.sfx.filter((s) => s.file_path.toLowerCase().includes(q) || s.context.toLowerCase().includes(q));
  }, [catalog, q]);

  const backgrounds = materials?.backgrounds || [];

  if (!catalog) {
    return <div className="py-12 text-center text-xs text-muted-foreground">Đang tải tài nguyên...</div>;
  }

  function updateCatalogLocal(next: AssetCatalog) {
    setDirty(true);
    onCatalogUpdated(next);
  }

  async function handleSave() {
    if (!catalog) return;
    setSaving(true);
    try {
      const saved = await api.saveCatalog(catalog);
      onCatalogUpdated(saved);
      setDirty(false);
      toast.success("Đã lưu assets_catalog.json");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function doRescan() {
    setRescanning(true);
    try {
      const fresh = await api.rescanCatalog();
      onCatalogUpdated(fresh);
      setDirty(false);
      await onRefreshAssets?.();
      toast.success(`Đã quét: ${fresh.memes.length} memes, ${fresh.sfx.length} sfx, ${fresh.bgm.length} bgm`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setRescanning(false);
    }
  }

  async function handleUpload(kind: MaterialKind, file: File | undefined) {
    if (!file) return;
    setUploading(kind);
    try {
      const res = await api.uploadMaterial(file, kind);
      await onRefreshAssets?.();
      toast.success(`Đã tải lên ${res.path}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setUploading(null);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    try {
      await api.deleteMaterial(deleteTarget.kind, deleteTarget.path);
      await onRefreshAssets?.();
      toast.success("Đã xóa file tài nguyên");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setDeleteTarget(null);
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
        <CardContent className="p-3 flex flex-wrap items-center gap-2.5">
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
            <Badge variant="secondary">{backgrounds.length} Nền</Badge>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => setCrawlOpen(true)}>
              <Download className="h-3.5 w-3.5" /> Crawl thêm
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={rescanning}
              onClick={() => (dirty ? setRescanConfirmOpen(true) : doRescan())}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${rescanning ? "animate-spin" : ""}`} />
              Quét thư mục
            </Button>
            <Button size="sm" onClick={handleSave} disabled={saving} className="relative">
              <Save className="h-3.5 w-3.5" />
              Lưu catalog
              {dirty && <span className="h-2 w-2 rounded-full bg-amber-300 ml-1" title="Chưa lưu" />}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Tabs value={subTab} onValueChange={setSubTab}>
        <TabsList>
          <TabsTrigger value="memes">Memes ({filteredMemes.length})</TabsTrigger>
          <TabsTrigger value="sfx">SFX ({filteredSfx.length})</TabsTrigger>
          <TabsTrigger value="bgm">Nhạc nền ({catalog.bgm.length})</TabsTrigger>
          <TabsTrigger value="backgrounds">Video nền ({backgrounds.length})</TabsTrigger>
          <TabsTrigger value="voices">Giọng đọc ({Object.keys(catalog.voices).length})</TabsTrigger>
          <TabsTrigger value="prompts">Kho kịch bản AI</TabsTrigger>
        </TabsList>

        <TabsContent value="memes" className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {([
                ["all", "Tất cả"],
                ["missing_context", "Thiếu context"],
                ["opaque_box", "Nền thô"],
                ["has_audio", "Có tiếng"],
              ] as const).map(([key, label]) => (
                <Button
                  key={key}
                  size="xs"
                  variant={memeFilter === key ? "default" : "outline"}
                  onClick={() => setMemeFilter(key)}
                >
                  {label}
                </Button>
              ))}
            </div>
            <label className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border text-xs cursor-pointer hover:bg-accent">
              {uploading === "memes" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
              Upload Meme
              <input type="file" accept=".mp4,.mov,.webm,.gif" className="hidden" onChange={(e) => handleUpload("memes", e.target.files?.[0])} />
            </label>
          </div>
          <Card>
            <div className="divide-y">
              {filteredMemes.map((m) => (
                <div key={m.id} className="grid grid-cols-12 items-center gap-3 p-2.5 text-xs">
                  <div className="col-span-4 flex items-center gap-2.5 min-w-0">
                    <button
                      type="button"
                      className="relative h-10 w-10 rounded overflow-hidden bg-zinc-100 dark:bg-zinc-800 shrink-0 group cursor-pointer"
                      title="Xem trước video meme"
                      onClick={() => setPreviewVideo({ title: m.file_path, url: materialFileUrl("memes", m.file_path) })}
                    >
                      <img src={materialThumbUrl("memes", m.file_path)} alt="" className="h-full w-full object-cover" />
                      <span className="absolute inset-0 bg-black/35 flex items-center justify-center opacity-0 group-hover:opacity-100">
                        <Play className="h-3.5 w-3.5 text-white" />
                      </span>
                    </button>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium truncate">{m.file_path.split("/").pop()}</span>
                        {m.quality_flag === "opaque_box" && <Badge variant="warning" className="px-1.5 py-0 text-[10px]">Nền thô</Badge>}
                        <Badge variant="outline" className="px-1.5 py-0 text-[10px]">{m.has_audio ? "Có tiếng" : "Im lặng"}</Badge>
                      </div>
                      <div className="text-[11px] text-muted-foreground truncate">{m.id}</div>
                    </div>
                  </div>
                  <div className="col-span-5">
                    <Input
                      value={m.context}
                      onChange={(e) =>
                        updateCatalogLocal({
                          ...catalog,
                          memes: catalog.memes.map((x) => (x.id === m.id ? { ...x, context: e.target.value } : x)),
                        })
                      }
                      placeholder="Ngữ cảnh dùng..."
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="col-span-2 flex items-center gap-1">
                    <Input
                      type="number"
                      min={1}
                      max={6}
                      step={0.5}
                      value={m.default_duration}
                      onChange={(e) =>
                        updateCatalogLocal({
                          ...catalog,
                          memes: catalog.memes.map((x) =>
                            x.id === m.id ? { ...x, default_duration: Number(e.target.value) || 3 } : x
                          ),
                        })
                      }
                      className="h-8 text-xs"
                    />
                    <span className="text-muted-foreground">s</span>
                  </div>
                  <div className="col-span-1 flex justify-end">
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7 text-muted-foreground hover:text-destructive"
                      onClick={() => setDeleteTarget({ kind: "memes", path: m.file_path })}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </TabsContent>

        <TabsContent value="sfx" className="space-y-2.5">
          <div className="flex justify-end">
            <label className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border text-xs cursor-pointer hover:bg-accent">
              {uploading === "sfx" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
              Upload SFX
              <input type="file" accept=".mp3,.wav,.m4a,.ogg" className="hidden" onChange={(e) => handleUpload("sfx", e.target.files?.[0])} />
            </label>
          </div>
          <Card>
            <div className="divide-y">
              {filteredSfx.map((s) => (
                <div key={s.id} className="grid grid-cols-12 items-center gap-3 p-2.5 text-xs">
                  <div className="col-span-5 flex items-center gap-2 min-w-0">
                    <AudioPlayButton src={materialFileUrl("sfx", s.file_path)} />
                    <div className="min-w-0">
                      <div className="font-medium truncate">{s.file_path.split("/").pop()?.split("__")[0]}</div>
                      <div className="text-[11px] text-muted-foreground truncate">{s.id}</div>
                    </div>
                  </div>
                  <div className="col-span-4">
                    <Input
                      value={s.context}
                      onChange={(e) =>
                        updateCatalogLocal({
                          ...catalog,
                          sfx: catalog.sfx.map((x) => (x.id === s.id ? { ...x, context: e.target.value } : x)),
                        })
                      }
                      placeholder="Ngữ cảnh SFX..."
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="col-span-2">
                    <NativeSelect
                      value={s.category || "reaction"}
                      onChange={(e) =>
                        updateCatalogLocal({
                          ...catalog,
                          sfx: catalog.sfx.map((x) =>
                            x.id === s.id ? { ...x, category: e.target.value as "transition" | "reaction" } : x
                          ),
                        })
                      }
                      className="h-8 text-xs"
                    >
                      <option value="reaction">reaction</option>
                      <option value="transition">transition</option>
                    </NativeSelect>
                  </div>
                  <div className="col-span-1 flex justify-end">
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7 text-muted-foreground hover:text-destructive"
                      onClick={() => setDeleteTarget({ kind: "sfx", path: s.file_path })}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </TabsContent>

        <TabsContent value="bgm" className="space-y-2.5">
          <div className="flex justify-end">
            <label className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border text-xs cursor-pointer hover:bg-accent">
              {uploading === "music" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
              Upload Nhạc nền
              <input type="file" accept=".mp3,.wav,.m4a,.ogg,.aac" className="hidden" onChange={(e) => handleUpload("music", e.target.files?.[0])} />
            </label>
          </div>
          <Card>
            <div className="divide-y">
              {catalog.bgm.map((b) => (
                <div key={b.id} className="grid grid-cols-12 items-center gap-3 p-2.5 text-xs">
                  <div className="col-span-7 flex items-center gap-2 min-w-0">
                    <AudioPlayButton src={materialFileUrl("music", b.file_path)} />
                    <div className="min-w-0">
                      <div className="font-medium truncate">{b.file_path}</div>
                      <div className="text-[11px] text-muted-foreground">{b.id}</div>
                    </div>
                  </div>
                  <div className="col-span-4">
                    <NativeSelect
                      value={b.mood}
                      onChange={(e) =>
                        updateCatalogLocal({
                          ...catalog,
                          bgm: catalog.bgm.map((x) => (x.id === b.id ? { ...x, mood: e.target.value as BgmMood } : x)),
                        })
                      }
                      className="h-8 text-xs"
                    >
                      <option value="funny_upbeat">funny_upbeat</option>
                      <option value="drama_tension">drama_tension</option>
                      <option value="chill">chill</option>
                      <option value="sad">sad</option>
                    </NativeSelect>
                  </div>
                  <div className="col-span-1 flex justify-end">
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7 text-muted-foreground hover:text-destructive"
                      onClick={() => setDeleteTarget({ kind: "music", path: b.file_path })}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </TabsContent>

        <TabsContent value="backgrounds" className="space-y-2.5">
          <div className="flex justify-end">
            <label className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border text-xs cursor-pointer hover:bg-accent">
              {uploading === "backgrounds" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
              Upload Video nền
              <input type="file" accept=".mp4,.mov,.mkv,.webm" className="hidden" onChange={(e) => handleUpload("backgrounds", e.target.files?.[0])} />
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {backgrounds.map((bg) => (
              <Card key={bg.path} className="overflow-hidden">
                <div
                  className="relative aspect-[9/14] bg-zinc-100 dark:bg-zinc-900 cursor-pointer group"
                  onClick={() => setPreviewVideo({ title: bg.name, url: materialFileUrl("backgrounds", bg.path) })}
                >
                  <img src={materialThumbUrl("backgrounds", bg.path)} alt={bg.name} className="h-full w-full object-cover" />
                  <div className="absolute inset-0 bg-black/25 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                    <Play className="h-8 w-8 text-white" />
                  </div>
                  <Badge className="absolute bottom-2 right-2 bg-black/75 text-white border-0">
                    {fmtDur(bg.duration)}
                  </Badge>
                </div>
                <CardContent className="p-2.5 flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium truncate" title={bg.path}>{bg.name}</span>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7 text-destructive shrink-0"
                    onClick={() => setDeleteTarget({ kind: "backgrounds", path: bg.path })}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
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
                      onChange={(e) =>
                        updateCatalogLocal({
                          ...catalog,
                          voices: {
                            ...catalog.voices,
                            [roleKey]: { ...info, gender: e.target.value as "male" | "female" },
                          },
                        })
                      }
                      className="h-8 text-xs"
                    >
                      <option value="male">Nam</option>
                      <option value="female">Nữ</option>
                    </NativeSelect>
                  </div>
                  <div className="col-span-5">
                    <NativeSelect
                      value={info.voice_id}
                      onChange={(e) =>
                        updateCatalogLocal({
                          ...catalog,
                          voices: { ...catalog.voices, [roleKey]: { ...info, voice_id: e.target.value } },
                        })
                      }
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
      <TabsContent value="prompts">
        <PromptLibraryPanel defaultScope={defaultPromptScope} />
      </TabsContent>
      </Tabs>

      {/* Crawl Dialog */}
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
                  <NativeSelect value={msOpts.sort} onChange={(e) => setMsOpts({ ...msOpts, sort: e.target.value })} className="mt-1 h-8 text-xs">
                    <option value="trending">Thịnh hành</option>
                    <option value="popular">Phổ biến</option>
                    <option value="newest">Mới nhất</option>
                  </NativeSelect>
                </div>
                <div>
                  <label className="text-muted-foreground">Nhóm</label>
                  <NativeSelect value={msOpts.category} onChange={(e) => setMsOpts({ ...msOpts, category: e.target.value })} className="mt-1 h-8 text-xs">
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
                  <label className="text-muted-foreground">Từ khóa</label>
                  <Input value={msOpts.query} onChange={(e) => setMsOpts({ ...msOpts, query: e.target.value })} placeholder="cat, laugh, shock..." className="mt-1 h-8 text-xs" />
                </div>
                <div>
                  <label className="text-muted-foreground">Số lượng</label>
                  <Input type="number" min={1} max={100} value={msOpts.limit} onChange={(e) => setMsOpts({ ...msOpts, limit: Number(e.target.value) || 20 })} className="mt-1 h-8 text-xs" />
                </div>
                <div>
                  <label className="text-muted-foreground">Max giây</label>
                  <Input type="number" min={1} max={30} step={0.5} value={msOpts.max_duration} onChange={(e) => setMsOpts({ ...msOpts, max_duration: Number(e.target.value) || 10 })} className="mt-1 h-8 text-xs" />
                </div>
              </div>
              <div className="flex items-center justify-between rounded-md border px-3 py-2">
                <span className="flex items-center gap-1.5 font-medium"><Sparkles className="h-3.5 w-3.5 text-amber-500" /> AI tự gắn context tiếng Việt</span>
                <Switch checked={msOpts.auto_tag_ai} onCheckedChange={(v) => setMsOpts({ ...msOpts, auto_tag_ai: v })} />
              </div>
              <Button className="w-full" size="sm" onClick={handleCrawlMemes} disabled={crawling}>
                {crawling ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />} Bắt đầu crawl Meme
              </Button>
            </TabsContent>
            <TabsContent value="aa" className="space-y-3 pt-2 text-xs">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-muted-foreground">Khu vực</label>
                  <NativeSelect value={aaOpts.country} onChange={(e) => setAaOpts({ ...aaOpts, country: e.target.value })} className="mt-1 h-8 text-xs">
                    <option value="vn">Việt Nam</option>
                    <option value="us">Mỹ</option>
                    <option value="global">Toàn cầu</option>
                  </NativeSelect>
                </div>
                <div>
                  <label className="text-muted-foreground">Loại SFX</label>
                  <NativeSelect value={aaOpts.sfx_category_filter} onChange={(e) => setAaOpts({ ...aaOpts, sfx_category_filter: e.target.value })} className="mt-1 h-8 text-xs">
                    <option value="all">Tất cả</option>
                    <option value="reaction">Reaction</option>
                    <option value="transition">Transition</option>
                  </NativeSelect>
                </div>
                <div className="col-span-2">
                  <label className="text-muted-foreground">Từ khóa</label>
                  <Input value={aaOpts.query} onChange={(e) => setAaOpts({ ...aaOpts, query: e.target.value })} placeholder="boom, bruh, pop..." className="mt-1 h-8 text-xs" />
                </div>
                <div>
                  <label className="text-muted-foreground">Số lượng</label>
                  <Input type="number" min={1} max={150} value={aaOpts.limit} onChange={(e) => setAaOpts({ ...aaOpts, limit: Number(e.target.value) || 30 })} className="mt-1 h-8 text-xs" />
                </div>
                <div>
                  <label className="text-muted-foreground">Max giây</label>
                  <Input type="number" min={0.5} max={15} step={0.5} value={aaOpts.max_duration} onChange={(e) => setAaOpts({ ...aaOpts, max_duration: Number(e.target.value) || 5 })} className="mt-1 h-8 text-xs" />
                </div>
              </div>
              <div className="flex items-center justify-between rounded-md border px-3 py-2">
                <span className="flex items-center gap-1.5 font-medium"><Sparkles className="h-3.5 w-3.5 text-amber-500" /> AI tự gắn context tiếng Việt</span>
                <Switch checked={aaOpts.auto_tag_ai} onCheckedChange={(v) => setAaOpts({ ...aaOpts, auto_tag_ai: v })} />
              </div>
              <Button className="w-full" size="sm" onClick={handleCrawlSfx} disabled={crawling}>
                {crawling ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />} Bắt đầu crawl SFX
              </Button>
            </TabsContent>
          </Tabs>
        </DialogContent>
      </Dialog>

      {/* Video Preview Dialog */}
      <Dialog open={!!previewVideo} onOpenChange={(o) => !o && setPreviewVideo(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm truncate pr-6">{previewVideo?.title}</DialogTitle>
          </DialogHeader>
          {previewVideo && (
            <video src={previewVideo.url} controls autoPlay className="w-full max-h-[70vh] rounded-lg bg-black" />
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={rescanConfirmOpen}
        onOpenChange={setRescanConfirmOpen}
        title="Bỏ thay đổi chưa lưu để quét lại?"
        description="Các chỉnh sửa context/mood bạn chưa bấm Lưu catalog có thể bị ghi đè."
        confirmLabel="Quét lại"
        onConfirm={doRescan}
      />

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title={`Xóa file tài nguyên này?`}
        description={deleteTarget?.path}
        confirmLabel="Xóa file"
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
