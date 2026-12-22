import type { AppConfig, AssetCatalog, JobInfo, MaterialsBundle, StorageStats, VoiceInfo } from "@/types";
import { request } from "./client";

export type MaterialKind = "memes" | "music" | "sfx" | "backgrounds";

export const coreApi = {
  getConfig: () => request<AppConfig>("/api/config"),
  saveConfig: (cfg: AppConfig) => request<AppConfig>("/api/config", { method: "PUT", json: cfg }),
  getStorageStats: () => request<StorageStats>("/api/storage/stats"),
  cleanTempCache: () =>
    request<{ freed_bytes: number; freed_label: string }>("/api/storage/clean-cache", { method: "POST" }),
  shutdown: () => request<{ ok: boolean }>("/api/shutdown", { method: "POST" }),
  getMaterials: () => request<MaterialsBundle>("/api/materials"),
  uploadMaterial: async (file: File, kind: MaterialKind = "memes", category = "") => {
    const qs = new URLSearchParams({ name: file.name, kind });
    if (category.trim()) qs.set("category", category.trim());
    const res = await fetch(`/api/materials/upload?${qs.toString()}`, {
      method: "POST",
      body: file,
    });
    if (!res.ok) {
      let msg = res.statusText;
      try {
        const err = await res.json();
        msg = typeof err.detail === "string" ? err.detail : JSON.stringify(err.detail);
      } catch {
        // ignore
      }
      throw new Error(msg || `HTTP ${res.status}`);
    }
    return (await res.json()) as { path: string; kind: MaterialKind };
  },
  uploadMeme: async (file: File) => coreApi.uploadMaterial(file, "memes"),
  deleteMaterial: (kind: MaterialKind, path: string) =>
    request<{ ok: boolean; path: string }>(`/api/materials/${kind}/${encodeURIComponent(path)}`, {
      method: "DELETE",
    }),
  getVoices: () => request<VoiceInfo[]>("/api/voices"),
  getJobs: () => request<JobInfo[]>("/api/jobs"),
  cancelJob: (id: number) => request<{ ok: boolean }>(`/api/jobs/${id}/cancel`, { method: "POST" }),
  retryJob: (id: number) => request<JobInfo>(`/api/jobs/${id}/retry`, { method: "POST" }),
  clearFinishedJobs: () => request<{ ok: boolean; removed: number }>("/api/jobs/finished", { method: "DELETE" }),

  getCatalog: () => request<AssetCatalog>("/api/catalog"),
  saveCatalog: (cat: AssetCatalog) => request<AssetCatalog>("/api/catalog", { method: "PUT", json: cat }),
  rescanCatalog: () => request<AssetCatalog>("/api/catalog/rescan", { method: "POST" }),
  crawlMemescreens: (body: {
    sort: string;
    category: string;
    query: string;
    limit: number;
    pages: number;
    max_duration: number;
    min_upvotes: number;
    auto_tag_ai: boolean;
  }) => request<JobInfo>("/api/assets/crawl/memescreens", { method: "POST", json: body }),
  crawlAudibleatlas: (body: {
    country: string;
    view: string;
    query: string;
    limit: number;
    pages: number;
    max_duration: number;
    min_favorites: number;
    sfx_category_filter: string;
    auto_tag_ai: boolean;
  }) => request<JobInfo>("/api/assets/crawl/audibleatlas", { method: "POST", json: body }),
};
