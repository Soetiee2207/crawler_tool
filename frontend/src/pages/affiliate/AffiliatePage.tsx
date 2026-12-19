import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Eye,
  Film,
  Loader2,
  MessageSquare,
  Plus,
  Save,
  ShieldAlert,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import type {
  AffiliateDraftSummary,
  AffiliateProduct,
  AffiliateProductDetail,
  AffiliateVaultItem,
} from "@/types";

interface AffiliatePageProps {
  onRenderStarted: () => void;
}

const STATUS_BADGE: Record<AffiliateVaultItem["status"], { label: string; variant: "secondary" | "outline" | "default" | "destructive" | "warning" }> = {
  pending: { label: "Chờ xin phép", variant: "warning" },
  contacted: { label: "Đã nhắn DM", variant: "secondary" },
  approved: { label: "Đã duyệt B-roll", variant: "default" },
  rejected: { label: "Từ chối", variant: "destructive" },
  self_shot: { label: "Tự quay", variant: "default" },
};

function parseTrimInput(raw: string): [number, number][] {
  const ranges: [number, number][] = [];
  for (const part of raw.split(",")) {
    const m = part.trim().match(/^(\d+(?:\.\d+)?)\s*[-:]\s*(\d+(?:\.\d+)?)$/);
    if (m) ranges.push([Number(m[1]), Number(m[2])]);
  }
  return ranges;
}

function formatTrimInput(ranges: [number, number][]): string {
  return ranges.map(([a, b]) => `${a}-${b}`).join(", ");
}

export function AffiliatePage({ onRenderStarted }: AffiliatePageProps) {
  const [products, setProducts] = useState<AffiliateProduct[]>([]);
  const [selectedPid, setSelectedPid] = useState("");
  const [detail, setDetail] = useState<AffiliateProductDetail | null>(null);
  const [newPid, setNewPid] = useState("");
  const [newName, setNewName] = useState("");
  const [newPrice, setNewPrice] = useState("");

  // Source inputs
  const [threadsRaw, setThreadsRaw] = useState("");
  const [shopRaw, setShopRaw] = useState("");
  const [reviewsRaw, setReviewsRaw] = useState("");
  const [priceToday, setPriceToday] = useState("");

  // Vault state
  const [refUrl, setRefUrl] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [uploadingSelf, setUploadingSelf] = useState(false);
  const [approveTarget, setApproveTarget] = useState<AffiliateVaultItem | null>(null);
  const [approveNote, setApproveNote] = useState("");
  const [approveTrim, setApproveTrim] = useState("0.5-3.5");
  const [approveProof, setApproveProof] = useState<File | null>(null);

  // Director & Render state
  const [extraNote, setExtraNote] = useState("");
  const [directing, setDirecting] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [preset, setPreset] = useState<"top_compact" | "center" | "bottom_compact">("top_compact");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [rendering, setRendering] = useState(false);

  const loadProducts = useCallback(async () => {
    try {
      const list = await api.affListProducts();
      setProducts(list);
      if (!selectedPid && list.length > 0) setSelectedPid(list[0].product_id);
    } catch {
      // ignore
    }
  }, [selectedPid]);

  const loadDetail = useCallback(async (pid: string) => {
    if (!pid) {
      setDetail(null);
      return;
    }
    try {
      const d = await api.affGetProduct(pid);
      setDetail(d);
      setPriceToday(d.product.confirmed_price_today || d.source?.confirmed_price_today || "");
      setThreadsRaw(d.source?.threads_notes.join("\n") || "");
      setShopRaw(d.source?.shop_facts.join("\n") || "");
      setReviewsRaw(d.source?.shop_reviews.join("\n") || "");
    } catch (e) {
      toast.error((e as Error).message);
    }
  }, []);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  useEffect(() => {
    setPreviewUrl(null);
    if (selectedPid) loadDetail(selectedPid);
  }, [selectedPid, loadDetail]);

  async function handleCreateProduct() {
    if (!newPid.trim() || !newName.trim()) {
      toast.error("Nhập mã sản phẩm và tên sản phẩm");
      return;
    }
    try {
      const p = await api.affCreateProduct({
        product_id: newPid.trim(),
        name: newName.trim(),
        confirmed_price_today: newPrice.trim(),
      });
      setNewPid("");
      setNewName("");
      setNewPrice("");
      await loadProducts();
      setSelectedPid(p.product_id);
      toast.success(`Đã tạo sản phẩm ${p.product_id}`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function handleSaveIngest() {
    if (!selectedPid) return;
    try {
      await api.affManualIngest(selectedPid, {
        product_name: detail?.product.name || selectedPid,
        confirmed_price_today: priceToday,
        threads_raw_text: threadsRaw,
        shop_raw_text: shopRaw,
        reviews_raw_text: reviewsRaw,
      });
      await api.affSetPrice(selectedPid, priceToday);
      await loadDetail(selectedPid);
      toast.success("Đã lưu nguồn dữ liệu (đã lọc PII) & Giá hôm nay");
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function handleCopyBookmarklet() {
    try {
      const { snippet } = await api.affGetBookmarklet();
      await navigator.clipboard.writeText(snippet);
      toast.success("Đã copy Bookmarklet (kéo thả vào thanh Bookmark để lấy dữ liệu nhanh)");
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function handleVaultDownload() {
    if (!selectedPid || !refUrl.trim()) return;
    setDownloading(true);
    try {
      await api.affVaultDownload(selectedPid, refUrl.trim());
      setRefUrl("");
      await loadDetail(selectedPid);
      toast.success("Đã tải về kho tham khảo (Chờ xin phép)");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setDownloading(false);
    }
  }

  async function handleUploadSelfShot(file: File | undefined) {
    if (!selectedPid || !file) return;
    setUploadingSelf(true);
    try {
      await api.affVaultSelfShot(selectedPid, file, file.name);
      await loadDetail(selectedPid);
      toast.success("Đã thêm clip tự quay vào approved_broll/");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setUploadingSelf(false);
    }
  }

  async function handleCopyDm(vid: string) {
    if (!selectedPid) return;
    try {
      const { text } = await api.affVaultDmTemplate(selectedPid, vid);
      await navigator.clipboard.writeText(text);
      toast.success("Đã copy mẫu tin nhắn xin phép");
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function handleConfirmApprove() {
    if (!selectedPid || !approveTarget) return;
    const ranges = parseTrimInput(approveTrim);
    try {
      await api.affVaultApprove(selectedPid, approveTarget.video_id, approveNote, ranges, approveProof);
      setApproveTarget(null);
      setApproveNote("");
      setApproveProof(null);
      await loadDetail(selectedPid);
      toast.success("Đã chuyển video vào approved_broll/");
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function handleDirect() {
    if (!selectedPid) return;
    setDirecting(true);
    try {
      await handleSaveIngest();
      const res = await api.affDirect(selectedPid, extraNote);
      setDetail((prev) => (prev ? { ...prev, draft: res } : prev));
      toast.success(`AI đã tạo kịch bản ${res.stats.word_count} từ`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setDirecting(false);
    }
  }

  async function handleSaveDraft(draft: AffiliateDraftSummary["draft"]) {
    if (!selectedPid) return;
    setSavingDraft(true);
    try {
      const saved = await api.affSaveDraft(selectedPid, draft);
      setDetail((prev) => (prev ? { ...prev, draft: saved } : prev));
      toast.success("Đã lưu kịch bản Affiliate");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSavingDraft(false);
    }
  }

  async function handlePreview() {
    if (!selectedPid || !detail?.draft) return;
    setPreviewing(true);
    try {
      await api.affSaveDraft(selectedPid, { ...detail.draft.draft, confirmed_price_today: priceToday });
      const res = await api.affPreview(selectedPid, preset);
      setPreviewUrl(res.url);
      toast.success(`Preview xong (${res.duration}s)`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setPreviewing(false);
    }
  }

  async function handleRender() {
    if (!selectedPid || !detail?.draft) return;
    setRendering(true);
    try {
      await api.affSaveDraft(selectedPid, { ...detail.draft.draft, confirmed_price_today: priceToday });
      await api.affRender(selectedPid, preset);
      onRenderStarted();
      toast.success("Đã đưa video Affiliate vào hàng đợi Render");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setRendering(false);
    }
  }

  const vault = detail?.vault || [];
  const approvedCount = vault.filter((v) => v.status === "approved" || v.status === "self_shot").length;
  const draftSummary = detail?.draft || null;
  const canRender = approvedCount > 0 && priceToday.trim().length > 0 && !!draftSummary;

  return (
    <div className="space-y-4">
      {/* Product switcher & quick create */}
      <Card>
        <CardContent className="p-3 flex flex-wrap items-center gap-2.5">
          <NativeSelect
            value={selectedPid}
            onChange={(e) => setSelectedPid(e.target.value)}
            className="h-8 w-64 text-xs"
          >
            <option value="">-- Chọn sản phẩm --</option>
            {products.map((p) => (
              <option key={p.product_id} value={p.product_id}>
                {p.name} ({p.product_id}) • B-roll: {p.vault_approved || 0}
              </option>
            ))}
          </NativeSelect>

          <Input
            value={newPid}
            onChange={(e) => setNewPid(e.target.value)}
            placeholder="Mã SP mới (vd: sp_quat_01)"
            className="h-8 w-44 text-xs"
          />
          <Input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Tên sản phẩm"
            className="h-8 w-48 text-xs"
          />
          <Input
            value={newPrice}
            onChange={(e) => setNewPrice(e.target.value)}
            placeholder="Giá hôm nay (vd: 149k)"
            className="h-8 w-36 text-xs"
          />
          <Button size="sm" onClick={handleCreateProduct}>
            <Plus className="h-3.5 w-3.5" /> Tạo SP
          </Button>

          {selectedPid && (
            <div className="ml-auto flex items-center gap-2">
              <Badge variant={approvedCount > 0 ? "default" : "destructive"}>
                B-roll hợp lệ: {approvedCount}
              </Badge>
              <Badge variant="outline">Dữ liệu cô lập: workspace/affiliate/</Badge>
            </div>
          )}
        </CardContent>
      </Card>

      {!selectedPid ? (
        <Card>
          <CardContent className="py-12 text-center text-xs text-muted-foreground">
            Tạo hoặc chọn một sản phẩm để bắt đầu (nhập nguồn, duyệt B-roll, tạo kịch bản AI).
          </CardContent>
        </Card>
      ) : (
        <Tabs defaultValue="vault">
          <TabsList>
            <TabsTrigger value="ingest">1. Nguồn & Giá hôm nay</TabsTrigger>
            <TabsTrigger value="vault">2. Media Vault ({vault.length})</TabsTrigger>
            <TabsTrigger value="fusion">3. Duyệt AI & Render</TabsTrigger>
          </TabsList>

          {/* 1. Ingest */}
          <TabsContent value="ingest" className="space-y-3">
            <Card>
              <CardHeader className="py-3 px-4 flex-row items-center justify-between space-y-0">
                <CardTitle className="text-sm">Dữ liệu 2 nguồn (tự lọc PII trước khi lưu)</CardTitle>
                <Button size="sm" variant="outline" onClick={handleCopyBookmarklet}>
                  <Copy className="h-3.5 w-3.5" /> Copy Bookmarklet lấy nguồn nhanh
                </Button>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="font-medium">Giá xác nhận hôm nay (bắt buộc)</label>
                    <Input
                      value={priceToday}
                      onChange={(e) => setPriceToday(e.target.value)}
                      placeholder="VD: 149k (kèm freeship)"
                      className="mt-1 h-8 text-xs"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="font-medium">Insight / Nỗi đau (Threads)</label>
                    <Textarea
                      rows={7}
                      value={threadsRaw}
                      onChange={(e) => setThreadsRaw(e.target.value)}
                      placeholder="Dán các câu comment/tâm sự thật trên Threads..."
                      className="mt-1 text-xs"
                    />
                  </div>
                  <div>
                    <label className="font-medium">Thông số & Fact (TikTok Shop)</label>
                    <Textarea
                      rows={7}
                      value={shopRaw}
                      onChange={(e) => setShopRaw(e.target.value)}
                      placeholder="Pin 4000mAh, 3 cấp gió, nặng 180g..."
                      className="mt-1 text-xs"
                    />
                  </div>
                  <div>
                    <label className="font-medium">Đánh giá / Nhược điểm thật</label>
                    <Textarea
                      rows={7}
                      value={reviewsRaw}
                      onChange={(e) => setReviewsRaw(e.target.value)}
                      placeholder="Bật mức 3 hơi ồn, giao 2 ngày..."
                      className="mt-1 text-xs"
                    />
                  </div>
                </div>
                <Button size="sm" onClick={handleSaveIngest}>
                  <Save className="h-3.5 w-3.5" /> Lưu nguồn & Giá hôm nay
                </Button>
              </CardContent>
            </Card>
          </TabsContent>

          {/* 2. Media Vault */}
          <TabsContent value="vault" className="space-y-3">
            <Card>
              <CardContent className="p-3 flex flex-wrap items-center gap-2">
                <Input
                  value={refUrl}
                  onChange={(e) => setRefUrl(e.target.value)}
                  placeholder="Dán link TikTok / video tham khảo để tải về reference_pending/..."
                  className="h-8 flex-1 min-w-[260px] text-xs"
                />
                <Button size="sm" onClick={handleVaultDownload} disabled={downloading || !refUrl.trim()}>
                  {downloading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                  Tải tham khảo
                </Button>

                <label className="inline-flex">
                  <input
                    type="file"
                    accept=".mp4,.mov,.webm,.mkv"
                    className="hidden"
                    onChange={(e) => handleUploadSelfShot(e.target.files?.[0])}
                  />
                  <span className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border text-xs font-medium cursor-pointer hover:bg-muted">
                    {uploadingSelf ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                    Upload clip tự quay
                  </span>
                </label>
              </CardContent>
            </Card>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {vault.map((v) => {
                const badge = STATUS_BADGE[v.status];
                return (
                  <Card key={v.video_id}>
                    <CardContent className="p-3 space-y-2 text-xs">
                      <video
                        src={v.file_url}
                        poster={v.thumb_url || undefined}
                        controls
                        className="w-full h-52 rounded bg-black object-contain"
                      />
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium truncate">{v.creator_handle || v.video_id}</span>
                        <Badge variant={badge.variant}>{badge.label}</Badge>
                      </div>
                      <div className="text-[11px] text-muted-foreground line-clamp-2">{v.caption}</div>
                      <div className="text-[11px] text-muted-foreground">
                        {v.duration}s • {v.width}x{v.height} • Trim: {formatTrimInput(v.trim_ranges) || "mặc định"}
                      </div>
                      {v.permission_note && (
                        <div className="text-[11px] text-emerald-600 dark:text-emerald-400">
                          Ghi chú: {v.permission_note}
                        </div>
                      )}
                      {v.status !== "self_shot" && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => handleCopyDm(v.video_id)}>
                            <Copy className="h-3 w-3" /> Mẫu DM
                          </Button>
                          {v.status === "pending" && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-[11px]"
                              onClick={() => api.affVaultContacted(selectedPid, v.video_id).then(() => loadDetail(selectedPid))}
                            >
                              <MessageSquare className="h-3 w-3" /> Đã nhắn
                            </Button>
                          )}
                          {v.status !== "approved" && (
                            <Button
                              size="sm"
                              className="h-7 text-[11px]"
                              onClick={() => {
                                setApproveTarget(v);
                                setApproveNote(v.permission_note || "");
                                setApproveTrim(formatTrimInput(v.trim_ranges) || `0.5-${Math.min(3.5, v.duration || 3.5)}`);
                              }}
                            >
                              <Check className="h-3 w-3" /> Duyệt dùng B-roll
                            </Button>
                          )}
                          {v.status !== "rejected" && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 text-[11px] text-destructive"
                              onClick={() => api.affVaultReject(selectedPid, v.video_id).then(() => loadDetail(selectedPid))}
                            >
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
          </TabsContent>

          {/* 3. AI Fusion & Render */}
          <TabsContent value="fusion" className="space-y-3">
            <Card>
              <CardContent className="p-3 flex flex-wrap items-center gap-2">
                <Input
                  value={extraNote}
                  onChange={(e) => setExtraNote(e.target.value)}
                  placeholder="Yêu cầu thêm cho AI Fusion (tùy chọn)..."
                  className="h-8 flex-1 min-w-[220px] text-xs"
                />
                <Button size="sm" onClick={handleDirect} disabled={directing}>
                  {directing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                  AI Tạo Kịch bản Fusion
                </Button>
              </CardContent>
            </Card>

            {draftSummary && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-8 space-y-3">
                  {draftSummary.risky_claims.length > 0 && (
                    <Card className="border-amber-500/60 bg-amber-50/40 dark:bg-amber-950/20">
                      <CardContent className="p-3 space-y-1 text-xs">
                        <div className="font-medium flex items-center gap-1.5 text-amber-700 dark:text-amber-300">
                          <ShieldAlert className="h-4 w-4" /> Phát hiện từ khóa rủi ro TikTok Shop:
                        </div>
                        {draftSummary.risky_claims.map((h, i) => (
                          <div key={i} className="text-[11px]">
                            • Cảnh #{h.scene_index}: "<strong>{h.matched_phrase}</strong>" → {h.suggestion}
                          </div>
                        ))}
                      </CardContent>
                    </Card>
                  )}

                  {draftSummary.warnings.length > 0 && (
                    <Card className="border-destructive/40">
                      <CardContent className="p-3 space-y-1 text-xs">
                        {draftSummary.warnings.map((w, i) => (
                          <div key={i} className="flex items-center gap-1.5 text-destructive">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> {w.message}
                          </div>
                        ))}
                      </CardContent>
                    </Card>
                  )}

                  {draftSummary.draft.scenes.map((sc, idx) => (
                    <Card key={sc.id}>
                      <CardContent className="p-3 space-y-2 text-xs">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <Badge variant="outline">Cảnh {idx + 1}</Badge>
                            <Badge variant="secondary">{sc.beat}</Badge>
                            <span className="font-medium">{sc.label}</span>
                          </div>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                          <div>
                            <label className="text-[11px] text-muted-foreground">Hiển thị trên thẻ (display_text)</label>
                            <Textarea
                              rows={3}
                              value={sc.display_text}
                              onChange={(e) => {
                                const scenes = draftSummary.draft.scenes.map((x) =>
                                  x.id === sc.id ? { ...x, display_text: e.target.value } : x
                                );
                                setDetail((prev) =>
                                  prev?.draft
                                    ? { ...prev, draft: { ...prev.draft, draft: { ...prev.draft.draft, scenes } } }
                                    : prev
                                );
                              }}
                              className="mt-1 text-xs"
                            />
                          </div>
                          <div>
                            <label className="text-[11px] text-muted-foreground">Giọng đọc (tts_text)</label>
                            <Textarea
                              rows={3}
                              value={sc.tts_text}
                              onChange={(e) => {
                                const scenes = draftSummary.draft.scenes.map((x) =>
                                  x.id === sc.id ? { ...x, tts_text: e.target.value } : x
                                );
                                setDetail((prev) =>
                                  prev?.draft
                                    ? { ...prev, draft: { ...prev.draft, draft: { ...prev.draft.draft, scenes } } }
                                    : prev
                                );
                              }}
                              className="mt-1 text-xs"
                            />
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  ))}

                  <Card>
                    <CardContent className="p-3 flex flex-wrap items-center gap-2 text-xs">
                      <Input
                        value={draftSummary.draft.cta_text}
                        onChange={(e) =>
                          setDetail((prev) =>
                            prev?.draft
                              ? { ...prev, draft: { ...prev.draft, draft: { ...prev.draft.draft, cta_text: e.target.value } } }
                              : prev
                          )
                        }
                        placeholder="Banner CTA cuối video..."
                        className="h-8 flex-1 text-xs"
                      />
                      <Button size="sm" variant="outline" onClick={() => handleSaveDraft(draftSummary.draft)} disabled={savingDraft}>
                        <Save className="h-3.5 w-3.5" /> Lưu chỉnh sửa
                      </Button>
                    </CardContent>
                  </Card>
                </div>

                <div className="lg:col-span-4 space-y-3">
                  <Card>
                    <CardHeader className="py-3 px-4">
                      <CardTitle className="text-sm">Pre-Export & Xuất video Affiliate</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3 text-xs">
                      <div className="flex items-center justify-between">
                        <span>Số từ / Thời lượng ước tính:</span>
                        <strong>{draftSummary.stats.word_count} từ (~{draftSummary.stats.estimated_duration}s)</strong>
                      </div>
                      <div className="flex items-center justify-between">
                        <span>B-roll đã duyệt:</span>
                        <Badge variant={approvedCount > 0 ? "default" : "destructive"}>{approvedCount} clip</Badge>
                      </div>
                      <div className="flex items-center justify-between">
                        <span>Giá hôm nay:</span>
                        <Badge variant={priceToday.trim() ? "secondary" : "destructive"}>
                          {priceToday.trim() || "Chưa xác nhận"}
                        </Badge>
                      </div>
                      <div>
                        <label className="text-muted-foreground">Vị trí thẻ trên B-roll</label>
                        <NativeSelect
                          value={preset}
                          onChange={(e) => setPreset(e.target.value as "top_compact" | "center" | "bottom_compact")}
                          className="mt-1 h-8 text-xs"
                        >
                          <option value="top_compact">Trên gọn (top_compact)</option>
                          <option value="center">Giữa (center)</option>
                          <option value="bottom_compact">Dưới gọn (bottom_compact)</option>
                        </NativeSelect>
                      </div>

                      {!canRender && (
                        <div className="rounded border border-destructive/40 bg-destructive/5 p-2 text-[11px] text-destructive">
                          Khóa Render: Cần ít nhất 1 B-roll trong <code>approved_broll/</code> và đã điền Giá hôm nay.
                        </div>
                      )}

                      <div className="flex gap-2">
                        <Button size="sm" variant="outline" className="flex-1" disabled={!canRender || previewing} onClick={handlePreview}>
                          {previewing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="h-3.5 w-3.5" />}
                          Xem trước MP4
                        </Button>
                        <Button size="sm" className="flex-1" disabled={!canRender || rendering} onClick={handleRender}>
                          {rendering ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Film className="h-3.5 w-3.5" />}
                          Xuất MP4
                        </Button>
                      </div>

                      {previewUrl && (
                        <video src={previewUrl} controls className="w-full rounded border bg-black aspect-[9/16]" />
                      )}
                    </CardContent>
                  </Card>
                </div>
              </div>
            )}
          </TabsContent>
        </Tabs>
      )}

      {/* Approve B-roll Dialog */}
      <Dialog open={!!approveTarget} onOpenChange={(o) => !o && setApproveTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base">Xác nhận xin phép & Cắt đoạn B-roll</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <div>
              <label className="font-medium">Đoạn sạch 2–4s (trim_ranges, cách nhau dấu phẩy)</label>
              <Input
                value={approveTrim}
                onChange={(e) => setApproveTrim(e.target.value)}
                placeholder="VD: 1.5-4.5, 8.0-11.0"
                className="mt-1 h-8 text-xs"
              />
            </div>
            <div>
              <label className="font-medium">Ghi chú xin phép</label>
              <Input
                value={approveNote}
                onChange={(e) => setApproveNote(e.target.value)}
                placeholder="VD: Creator đồng ý qua DM ngày 17/12"
                className="mt-1 h-8 text-xs"
              />
            </div>
            <div>
              <label className="font-medium">Ảnh bằng chứng xin phép (tùy chọn)</label>
              <Input
                type="file"
                accept="image/*"
                onChange={(e) => setApproveProof(e.target.files?.[0] || null)}
                className="mt-1 h-8 text-xs"
              />
            </div>
            <Button className="w-full" size="sm" onClick={handleConfirmApprove}>
              <Check className="h-3.5 w-3.5" /> Duyệt & Chuyển sang approved_broll/
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
