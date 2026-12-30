import type {
  AffiliateDraftSummary,
  AffiliateProduct,
  AffiliateProductDetail,
  AffiliateVaultItem,
  DirectorOptions,
  JobInfo,
} from "@/types";
import { request } from "./client";

export const affiliateApi = {
  affListProducts: () => request<AffiliateProduct[]>("/api/affiliate/products"),
  affCreateProduct: (body: { product_id: string; name: string; confirmed_price_today: string }) =>
    request<AffiliateProduct>("/api/affiliate/products", { method: "POST", json: body }),
  affDeleteProduct: (pid: string) =>
    request<{ ok: boolean; product_id: string }>(`/api/affiliate/products/${encodeURIComponent(pid)}`, {
      method: "DELETE",
    }),
  affGetProduct: (pid: string) =>
    request<AffiliateProductDetail>(`/api/affiliate/products/${encodeURIComponent(pid)}`),
  affSetPrice: (pid: string, confirmed_price_today: string) =>
    request<{ ok: boolean; confirmed_price_today: string }>(
      `/api/affiliate/products/${encodeURIComponent(pid)}/price`,
      { method: "PATCH", json: { confirmed_price_today } }
    ),
  affGetBookmarklet: () => request<{ snippet: string }>("/api/affiliate/bookmarklet"),
  affManualIngest: (
    pid: string,
    body: {
      product_name: string;
      confirmed_price_today: string;
      threads_raw_text: string;
      shop_raw_text: string;
      reviews_raw_text: string;
    }
  ) => request(`/api/affiliate/products/${encodeURIComponent(pid)}/ingest`, { method: "POST", json: body }),
  affDownloadReviewMedia: (
    pid: string,
    body: { media_ids: string[]; select_as_broll?: boolean; permission_noted?: boolean }
  ) =>
    request<JobInfo>(`/api/affiliate/products/${encodeURIComponent(pid)}/review-media/download`, {
      method: "POST",
      json: body,
    }),
  affPatchReviewMedia: (
    pid: string,
    mediaId: string,
    body: { selected_as_broll?: boolean; permission_noted?: boolean }
  ) =>
    request(`/api/affiliate/products/${encodeURIComponent(pid)}/review-media/${encodeURIComponent(mediaId)}`, {
      method: "PATCH",
      json: body,
    }),
  affImportReviewMedia: (
    pid: string,
    items: {
      review_id: string;
      media_url: string;
      media_type: "video" | "image";
      reviewer_handle: string;
      reviewer_name: string;
      review_text: string;
      rating?: number | null;
    }[]
  ) =>
    request<{
      imported: AffiliateVaultItem[];
      skipped: { url: string; reason: string }[];
      errors: { url: string; error: string }[];
    }>(`/api/affiliate/products/${encodeURIComponent(pid)}/vault/import-review-media`, {
      method: "POST",
      json: { items },
    }),
  affToggleVaultSelect: (pid: string, vid: string, selected: boolean) =>
    request<AffiliateVaultItem>(
      `/api/affiliate/products/${encodeURIComponent(pid)}/vault/${encodeURIComponent(vid)}/select`,
      { method: "PATCH", json: { selected } }
    ),
  affVaultDownload: (pid: string, url: string) =>
    request<AffiliateVaultItem>(`/api/affiliate/products/${encodeURIComponent(pid)}/vault/download`, {
      method: "POST",
      json: { url },
    }),
  affVaultSelfShot: async (pid: string, file: File, caption = "Tự quay") => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("caption", caption);
    return request<AffiliateVaultItem>(`/api/affiliate/products/${encodeURIComponent(pid)}/vault/self-shot`, {
      method: "POST",
      body: fd,
    });
  },
  affVaultContacted: (pid: string, vid: string) =>
    request<AffiliateVaultItem>(
      `/api/affiliate/products/${encodeURIComponent(pid)}/vault/${encodeURIComponent(vid)}/contacted`,
      { method: "POST" }
    ),
  affVaultApprove: async (
    pid: string,
    vid: string,
    permission_note: string,
    trim_ranges: [number, number][],
    proofFile?: File | null
  ) => {
    const fd = new FormData();
    fd.append("permission_note", permission_note);
    fd.append("trim_ranges_json", JSON.stringify(trim_ranges));
    if (proofFile) fd.append("proof", proofFile);
    return request<AffiliateVaultItem>(
      `/api/affiliate/products/${encodeURIComponent(pid)}/vault/${encodeURIComponent(vid)}/approve`,
      { method: "POST", body: fd }
    );
  },
  affVaultReject: (pid: string, vid: string, reason = "") =>
    request<AffiliateVaultItem>(
      `/api/affiliate/products/${encodeURIComponent(pid)}/vault/${encodeURIComponent(vid)}/reject`,
      { method: "POST", json: { reason } }
    ),
  affVaultDmTemplate: (pid: string, vid: string) =>
    request<{ text: string }>(
      `/api/affiliate/products/${encodeURIComponent(pid)}/vault/${encodeURIComponent(vid)}/dm-template`
    ),
  affDirect: (pid: string, extra_instruction = "", opts?: Partial<DirectorOptions>) =>
    request<AffiliateDraftSummary>(`/api/affiliate/products/${encodeURIComponent(pid)}/direct`, {
      method: "POST",
      json: {
        extra_instruction,
        ...(opts?.target_duration ? { target_duration: opts.target_duration } : {}),
        ...(opts?.story_style ? { story_style: opts.story_style } : {}),
        ...(typeof opts?.two_pass_polish === "boolean" ? { two_pass_polish: opts.two_pass_polish } : {}),
        ...(opts?.template_id ? { template_id: opts.template_id } : {}),
      },
    }),
  affSaveDraft: (pid: string, draft: AffiliateDraftSummary["draft"]) =>
    request<AffiliateDraftSummary>(`/api/affiliate/products/${encodeURIComponent(pid)}/draft`, {
      method: "PUT",
      json: draft,
    }),
  affPreflight: (pid: string, card_layout_preset: string, voice?: string) =>
    request<{ predicted_total_duration: number; warnings: { message: string }[]; geometry?: { overlaps?: unknown[] } }>(
      `/api/affiliate/products/${encodeURIComponent(pid)}/preflight`,
      {
        method: "POST",
        json: voice ? { card_layout_preset, voice } : { card_layout_preset },
      }
    ),
  affPreview: (pid: string, card_layout_preset: string, voice?: string) =>
    request<{ url: string; duration: number }>(`/api/affiliate/products/${encodeURIComponent(pid)}/preview`, {
      method: "POST",
      json: voice ? { card_layout_preset, voice } : { card_layout_preset },
    }),
  affRender: (pid: string, card_layout_preset: string, voice?: string) =>
    request<JobInfo>(`/api/affiliate/products/${encodeURIComponent(pid)}/render`, {
      method: "POST",
      json: voice ? { card_layout_preset, voice } : { card_layout_preset },
    }),
};
