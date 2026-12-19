import type {
  AffiliateDraftSummary,
  AffiliateProduct,
  AffiliateProductDetail,
  AffiliateVaultItem,
  AiDirectResult,
  AppConfig,
  AssetCatalog,
  JobInfo,
  MaterialsBundle,
  PacingItem,
  PreflightReport,
  Project,
  ProjectSummary,
  Segment,
  StorageStats,
  ThreadPost,
  VideoRecord,
  VoiceInfo,
} from "@/types";

async function request<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const opts: RequestInit = { ...init };
  if (init?.json !== undefined) {
    opts.body = JSON.stringify(init.json);
    opts.headers = { "Content-Type": "application/json", ...init.headers };
  }
  const res = await fetch(path, opts);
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
  const ct = res.headers.get("content-type") || "";
  if (ct.includes("json")) return res.json() as Promise<T>;
  return (await res.blob()) as unknown as T;
}

export const api = {
  getConfig: () => request<AppConfig>("/api/config"),
  saveConfig: (cfg: AppConfig) => request<AppConfig>("/api/config", { method: "PUT", json: cfg }),
  getStorageStats: () => request<StorageStats>("/api/storage/stats"),
  cleanTempCache: () => request<{ freed_bytes: number; freed_label: string }>("/api/storage/clean-cache", { method: "POST" }),
  shutdown: () => request<{ ok: boolean }>("/api/shutdown", { method: "POST" }),
  getMaterials: () => request<MaterialsBundle>("/api/materials"),
  getVoices: () => request<VoiceInfo[]>("/api/voices"),
  getJobs: () => request<JobInfo[]>("/api/jobs"),
  cancelJob: (id: number) => request<{ ok: boolean }>(`/api/jobs/${id}/cancel`, { method: "POST" }),

  // Crawl & Sources
  startCrawl: (body: unknown) => request<JobInfo>("/api/crawl", { method: "POST", json: body }),
  getSources: () =>
    request<{ sources: { username: string; last_crawled?: string }[]; suggested: { username: string; posts: number }[] }>(
      "/api/sources"
    ),
  addSource: (username: string) => request<{ ok: boolean; username: string }>("/api/sources", { method: "POST", json: { username } }),
  removeSource: (username: string) => request<{ ok: boolean }>(`/api/sources/${encodeURIComponent(username)}`, { method: "DELETE" }),

  // Library
  getQueries: () => request<{ query: string; count: number }[]>("/api/queries"),
  getPosts: (params: URLSearchParams) =>
    request<{ items: ThreadPost[]; total: number; starred: number }>(`/api/posts?${params.toString()}`),
  getPost: (code: string) => request<ThreadPost>(`/api/posts/${code}`),
  starPost: (code: string, starred: boolean) =>
    request<{ ok: boolean; starred: number }>(`/api/posts/${code}/star`, { method: "PUT", json: { starred } }),
  deletePost: (code: string) => request<{ ok: boolean }>(`/api/posts/${code}`, { method: "DELETE" }),
  deleteUnstarredPosts: () => request<{ ok: boolean; deleted: number }>("/api/posts", { method: "DELETE" }),

  // Catalog & Asset Crawlers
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

  // AI Director & Pacing
  aiDirect: (body: {
    post_code?: string;
    raw_post_username?: string;
    raw_post_text?: string;
    raw_comments_text?: string;
    extra_instruction?: string;
  }) => request<AiDirectResult>("/api/ai/direct", { method: "POST", json: body }),

  checkPacing: (body: { segments: Segment[]; voice: string; precision: "fp32" | "int8"; speed: number }) =>
    request<{ items: PacingItem[] }>("/api/ai/check-pacing", { method: "POST", json: body }),

  splitSegment: (body: { segment: Segment; audio_duration: number; speed: number }) =>
    request<{ segments: Segment[] }>("/api/ai/split-segment", { method: "POST", json: body }),

  syncTts: (display_text: string) =>
    request<{ read_text: string }>("/api/ai/sync-tts", { method: "POST", json: { display_text } }),

  preflight: (project: Project) =>
    request<PreflightReport>("/api/preflight", { method: "POST", json: project }),

  // TTS, Card, Projects & Render
  tts: (body: { text: string; voice: string; precision: "fp32" | "int8"; normalize?: boolean }) =>
    request<{ url: string; duration: number }>("/api/tts", { method: "POST", json: body }),
  buildScript: (items: { code: string; reply_codes: string[] }[], max_lines = 5, with_image = true) =>
    request<Segment[]>("/api/script", { method: "POST", json: { items, max_lines, with_image } }),
  renderCardBlob: (segment: Segment, theme: "light" | "dark") =>
    request<Blob>("/api/card", { method: "POST", json: { segment, theme } }),
  renderTextBlob: (text: string) => request<Blob>(`/api/text-image?text=${encodeURIComponent(text)}`),
  previewRender: (project: Project) =>
    request<{ url: string; duration: number }>("/api/preview-render", { method: "POST", json: project }),
  renderVideo: (project: Project) => request<JobInfo>("/api/render", { method: "POST", json: project }),

  getProjects: () => request<ProjectSummary[]>("/api/projects"),
  getProject: (id: string) => request<Project>(`/api/projects/${id}`),
  saveProject: (id: string, project: Project) =>
    request<{ saved: boolean }>(`/api/projects/${id}`, { method: "POST", json: project }),
  deleteProject: (id: string) => request<{ ok: boolean }>(`/api/projects/${id}`, { method: "DELETE" }),

  uploadMeme: async (file: File) => {
    const res = await fetch(`/api/materials/upload?name=${encodeURIComponent(file.name)}`, {
      method: "POST",
      body: file,
    });
    if (!res.ok) throw new Error(await res.text());
    return (await res.json()) as { path: string };
  },

  // Videos
  getVideos: () => request<VideoRecord[]>("/api/videos"),
  rescheduleVideo: (id: number, publish_at: string | null) =>
    request<{ ok: boolean }>(`/api/videos/${id}`, { method: "PATCH", json: { publish_at } }),
  openVideoFolder: (id: number) => request<{ ok: boolean }>(`/api/videos/${id}/open`, { method: "POST" }),
  deleteVideo: (id: number) => request<{ ok: boolean }>(`/api/videos/${id}`, { method: "DELETE" }),

  // Affiliate (Isolated Pipeline)
  affListProducts: () => request<AffiliateProduct[]>("/api/affiliate/products"),
  affCreateProduct: (body: { product_id: string; name: string; confirmed_price_today: string }) =>
    request<AffiliateProduct>("/api/affiliate/products", { method: "POST", json: body }),
  affGetProduct: (pid: string) => request<AffiliateProductDetail>(`/api/affiliate/products/${encodeURIComponent(pid)}`),
  affSetPrice: (pid: string, confirmed_price_today: string) =>
    request<{ ok: boolean; confirmed_price_today: string }>(`/api/affiliate/products/${encodeURIComponent(pid)}/price`, {
      method: "PATCH",
      json: { confirmed_price_today },
    }),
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
  affPreview: (pid: string, card_layout_preset: string) =>
    request<{ url: string; duration: number }>(`/api/affiliate/products/${encodeURIComponent(pid)}/preview`, {
      method: "POST",
      json: { card_layout_preset },
    }),
  affRender: (pid: string, card_layout_preset: string) =>
    request<JobInfo>(`/api/affiliate/products/${encodeURIComponent(pid)}/render`, {
      method: "POST",
      json: { card_layout_preset },
    }),
};

export const materialFileUrl = (kind: string, path: string) =>
  `/api/materials/file/${kind}/${encodeURIComponent(path)}`;
export const materialThumbUrl = (kind: string, path: string) =>
  `/api/materials/thumb/${kind}/${encodeURIComponent(path)}`;
