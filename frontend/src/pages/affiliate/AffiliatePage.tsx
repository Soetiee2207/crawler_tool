import { useCallback, useEffect, useState } from "react";
import { AlertCircle, Check, CheckCircle2, Package } from "lucide-react";
import { toast } from "sonner";
import { DEFAULT_DIRECTOR_OPTIONS } from "@/components/shared/DirectorOptionsBar";
import { EmptyState } from "@/components/shared/EmptyState";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import type {
  AffiliateDraftSummary,
  AffiliateProduct,
  AffiliateProductDetail,
  AffiliateVaultItem,
  DirectorOptions,
  MaterialsBundle,
  SfxAsset,
  VoiceInfo,
} from "@/types";
import { IngestStep } from "./IngestStep";
import { ProductSidebar } from "./ProductSidebar";
import { ScriptRenderStep } from "./ScriptRenderStep";
import { formatTrimInput, VaultStep } from "./VaultStep";

interface AffiliatePageProps {
  voices: VoiceInfo[];
  defaultVoice: string;
  defaultWatermark?: string;
  music: MaterialsBundle["music"];
  sfxAssets: SfxAsset[];
  onRenderStarted: () => void;
  onOpenPromptLibrary?: () => void;
}

type StepKey = "ingest" | "vault" | "fusion";

function parseTrimInput(raw: string): [number, number][] {
  const ranges: [number, number][] = [];
  for (const part of raw.split(",")) {
    const m = part.trim().match(/^(\d+(?:\.\d+)?)\s*[-:]\s*(\d+(?:\.\d+)?)$/);
    if (m) ranges.push([Number(m[1]), Number(m[2])]);
  }
  return ranges;
}

export function AffiliatePage({
  voices,
  defaultVoice,
  defaultWatermark = "",
  music,
  sfxAssets,
  onRenderStarted,
  onOpenPromptLibrary,
}: AffiliatePageProps) {
  const [products, setProducts] = useState<AffiliateProduct[]>([]);
  const [selectedPid, setSelectedPid] = useState("");
  const [detail, setDetail] = useState<AffiliateProductDetail | null>(null);
  const [step, setStep] = useState<StepKey>("ingest");

  const [sourceUrl, setSourceUrl] = useState("");
  const [threadsRaw, setThreadsRaw] = useState("");
  const [shopRaw, setShopRaw] = useState("");
  const [reviewsRaw, setReviewsRaw] = useState("");
  const [priceToday, setPriceToday] = useState("");

  const [downloading, setDownloading] = useState(false);
  const [downloadingReviewMedia, setDownloadingReviewMedia] = useState(false);
  const [downloadStatus, setDownloadStatus] = useState("");
  const [uploadingSelf, setUploadingSelf] = useState(false);
  const [approveTarget, setApproveTarget] = useState<AffiliateVaultItem | null>(null);
  const [approveNote, setApproveNote] = useState("");
  const [approveTrim, setApproveTrim] = useState("0.5-3.5");
  const [approveProof, setApproveProof] = useState<File | null>(null);

  const [extraNote, setExtraNote] = useState("");
  const [directorOpts, setDirectorOpts] = useState<DirectorOptions>(DEFAULT_DIRECTOR_OPTIONS);
  const [directing, setDirecting] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [preset, setPreset] = useState<"visual_subtitle" | "top_compact" | "center" | "bottom_compact">("visual_subtitle");
  const [selectedVoice, setSelectedVoice] = useState("");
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
      setSourceUrl(d.source?.source_url || d.source?.shop_url || "");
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

  async function handleCreateProduct(body: { product_id: string; name: string; confirmed_price_today: string }) {
    try {
      const p = await api.affCreateProduct(body);
      await loadProducts();
      setSelectedPid(p.product_id);
      setStep("ingest");
      toast.success(`Đã tạo sản phẩm ${p.product_id}`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function handleDeleteProduct(pid: string) {
    try {
      await api.affDeleteProduct(pid);
      toast.success(`Đã xóa ${pid}`);
      if (selectedPid === pid) {
        setSelectedPid("");
        setDetail(null);
      }
      await loadProducts();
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
      toast.success("Đã lưu nguồn dữ liệu & Giá hôm nay");
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function handleCopyBookmarklet() {
    try {
      const { snippet } = await api.affGetBookmarklet();
      await navigator.clipboard.writeText(snippet);
      toast.success("Đã copy Bookmarklet (dự phòng)");
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function handleVaultDownload(url: string) {
    if (!selectedPid) return;
    setDownloading(true);
    try {
      await api.affVaultDownload(selectedPid, url);
      await loadDetail(selectedPid);
      toast.success("Đã tải về kho tham khảo (Chờ xin phép)");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setDownloading(false);
    }
  }

  async function handleDownloadReviewMedia(mediaIds: string[], selectAsBroll: boolean, permissionNoted: boolean) {
    if (!selectedPid || mediaIds.length === 0) return;
    setDownloadingReviewMedia(true);
    setDownloadStatus("Đang đưa tác vụ tải media review vào hàng đợi...");
    try {
      const job = await api.affDownloadReviewMedia(selectedPid, {
        media_ids: mediaIds,
        select_as_broll: selectAsBroll,
        permission_noted: permissionNoted,
      });
      onRenderStarted();
      let done = false;
      for (let i = 0; i < 150 && !done; i++) {
        await new Promise((r) => setTimeout(r, 1500));
        const list = await api.getJobs();
        const cur = list.find((j) => j.id === job.id);
        if (!cur) break;
        const lastLog = cur.log?.[cur.log.length - 1]?.[1];
        if (lastLog) setDownloadStatus(lastLog);
        if (cur.status === "done") {
          done = true;
          await loadDetail(selectedPid);
          await loadProducts();
          toast.success(lastLog || "Đã tải xong media review vào Kho B-roll");
        } else if (cur.status === "failed" || cur.status === "error" || cur.status === "cancelled") {
          done = true;
          toast.error(cur.error || "Tải media review thất bại");
        }
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setDownloadingReviewMedia(false);
      setDownloadStatus("");
    }
  }

  async function handleToggleVaultSelect(vid: string, selected: boolean) {
    if (!selectedPid) return;
    try {
      await api.affToggleVaultSelect(selectedPid, vid, selected);
      await loadDetail(selectedPid);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function handleUploadSelfShot(file: File | undefined) {
    if (!selectedPid || !file) return;
    setUploadingSelf(true);
    try {
      await api.affVaultSelfShot(selectedPid, file, file.name);
      await loadDetail(selectedPid);
      await loadProducts();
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
    try {
      await api.affVaultApprove(
        selectedPid,
        approveTarget.video_id,
        approveNote,
        parseTrimInput(approveTrim),
        approveProof
      );
      setApproveTarget(null);
      setApproveNote("");
      setApproveProof(null);
      await loadDetail(selectedPid);
      await loadProducts();
      toast.success("Đã duyệt dùng B-roll");
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function handleDirect() {
    if (!selectedPid) return;
    setDirecting(true);
    try {
      await handleSaveIngest();
      const res = await api.affDirect(selectedPid, extraNote, directorOpts);
      setDetail((prev) => (prev ? { ...prev, draft: res } : prev));
      const p2Note = res.stats.pass2_fallback ? " (fallback bước 1)" : res.stats.two_pass_used ? " (2 bước)" : "";
      toast.success(`AI đã tạo kịch bản ${res.stats.word_count} từ${p2Note}`);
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
      const res = await api.affPreview(selectedPid, preset, selectedVoice || undefined);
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
      await api.affRender(selectedPid, preset, selectedVoice || undefined);
      onRenderStarted();
      toast.success("Đã đưa video Affiliate vào hàng đợi Render");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setRendering(false);
    }
  }

  const vault = detail?.vault || [];
  const reviewMedia = detail?.source?.review_media || [];
  const reviewCount = detail?.source?.shop_reviews?.length || 0;
  const reviewImages = vault.filter((v) => v.media_type === "image");
  const approvedCount = vault.filter(
    (v) =>
      (v.media_type ?? "video") === "video" &&
      (v.status === "approved" || v.status === "self_shot") &&
      v.selected_for_render !== false
  ).length;
  const draftSummary = detail?.draft || null;
  const step1Done = priceToday.trim().length > 0;
  const step2Done = approvedCount > 0 || reviewImages.length > 0;
  const step3Done = !!draftSummary;

  return (
    <div className="flex flex-col lg:flex-row gap-4">
      <ProductSidebar
        products={products}
        selectedPid={selectedPid}
        onSelect={setSelectedPid}
        onCreate={handleCreateProduct}
        onDelete={handleDeleteProduct}
      />

      <div className="flex-1 min-w-0 space-y-4">
        {!selectedPid ? (
          <EmptyState
            icon={Package}
            title="Chọn hoặc tạo một sản phẩm"
            description="Nhập nguồn & giá hôm nay, duyệt B-roll, sau đó tạo kịch bản Fusion AI và xuất video."
          />
        ) : (
          <>
            {/* Stepper Header */}
            <div className="grid grid-cols-3 gap-2">
              {([
                { id: "ingest" as const, num: 1, title: "Nguồn & Giá hôm nay", ok: step1Done, meta: step1Done ? priceToday : "Chưa có giá" },
                { id: "vault" as const, num: 2, title: "Kho B-roll (Vault)", ok: step2Done, meta: approvedCount > 0 ? `${approvedCount} video B-roll` : reviewImages.length > 0 ? `${reviewImages.length} ảnh (Ken Burns)` : "Thiếu ảnh/video" },
                { id: "fusion" as const, num: 3, title: "Kịch bản AI & Xuất", ok: step3Done, meta: step3Done ? `${draftSummary!.stats.word_count} từ` : "Chưa tạo" },
              ]).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setStep(s.id)}
                  className={cn(
                    "flex items-center gap-2.5 rounded-lg border p-2.5 text-left transition-colors cursor-pointer bg-card",
                    step === s.id ? "border-primary ring-1 ring-primary" : "hover:bg-accent"
                  )}
                >
                  {s.ok ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertCircle className="h-4 w-4 text-amber-500 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">{s.num}. {s.title}</div>
                    <div className="text-[11px] text-muted-foreground truncate">{s.meta}</div>
                  </div>
                </button>
              ))}
            </div>

            {step === "ingest" && (
              <IngestStep
                sourceUrl={sourceUrl}
                reviewCount={reviewCount}
                reviewMediaCount={reviewMedia.length}
                priceToday={priceToday}
                onPriceChange={setPriceToday}
                threadsRaw={threadsRaw}
                onThreadsChange={setThreadsRaw}
                shopRaw={shopRaw}
                onShopChange={setShopRaw}
                reviewsRaw={reviewsRaw}
                onReviewsChange={setReviewsRaw}
                onSave={handleSaveIngest}
                onCopyBookmarklet={handleCopyBookmarklet}
              />
            )}

            {step === "vault" && (
              <VaultStep
                productId={selectedPid}
                vault={vault}
                reviewMedia={reviewMedia}
                downloading={downloading}
                downloadingReviewMedia={downloadingReviewMedia}
                downloadStatus={downloadStatus}
                uploadingSelf={uploadingSelf}
                onDownload={handleVaultDownload}
                onDownloadReviewMedia={handleDownloadReviewMedia}
                onUploadSelfShot={handleUploadSelfShot}
                onCopyDm={handleCopyDm}
                onMarkContacted={(vid) => api.affVaultContacted(selectedPid, vid).then(() => loadDetail(selectedPid))}
                onOpenApprove={(v) => {
                  setApproveTarget(v);
                  setApproveNote(v.permission_note || "");
                  setApproveTrim(formatTrimInput(v.trim_ranges) || `0.5-${Math.min(3.5, v.duration || 3.5)}`);
                }}
                onReject={(vid) => api.affVaultReject(selectedPid, vid).then(() => loadDetail(selectedPid))}
                onToggleSelect={handleToggleVaultSelect}
              />
            )}

            {step === "fusion" && (
              <ScriptRenderStep
                draftSummary={draftSummary}
                reviewImages={reviewImages}
                music={music}
                sfxAssets={sfxAssets}
                extraNote={extraNote}
                onExtraNoteChange={setExtraNote}
                directorOpts={directorOpts}
                onDirectorOptsChange={setDirectorOpts}
                onOpenPromptLibrary={onOpenPromptLibrary}
                directing={directing}
                savingDraft={savingDraft}
                preset={preset}
                onPresetChange={setPreset}
                voices={voices}
                voice={selectedVoice}
                defaultVoice={defaultVoice}
                defaultWatermark={defaultWatermark}
                onVoiceChange={setSelectedVoice}
                approvedCount={approvedCount}
                priceToday={priceToday}
                previewUrl={previewUrl}
                previewing={previewing}
                rendering={rendering}
                onDirect={handleDirect}
                onUpdateDraft={(next) =>
                  setDetail((prev) => (prev?.draft ? { ...prev, draft: { ...prev.draft, draft: next } } : prev))
                }
                onSaveDraft={handleSaveDraft}
                onPreview={handlePreview}
                onRender={handleRender}
              />
            )}
          </>
        )}
      </div>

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
              <Check className="h-3.5 w-3.5" /> Duyệt &amp; Chuyển sang approved_broll/
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
