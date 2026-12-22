import type {
  AffiliateDraftSummary,
  AffiliateProduct,
  AffiliateProductDetail,
  AffiliateVaultItem,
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
  affDirect: (pid: string, extra_instruction = "") =>
    request<AffiliateDraftSummary>(`/api/affiliate/products/${encodeURIComponent(pid)}/direct`, {
      method: "POST",
      json: { extra_instruction },
    }),
  affSaveDraft: (pid: string, draft: AffiliateDraftSummary["draft"]) =>
    request<AffiliateDraftSummary>(`/api/affiliate/products/${encodeURIComponent(pid)}/draft`, {
      method: "PUT",
      json: draft,
    }),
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
