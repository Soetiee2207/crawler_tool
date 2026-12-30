import type {
  AiDirectResult,
  JobInfo,
  PacingItem,
  PreflightReport,
  Project,
  ProjectSummary,
  Segment,
  StoryStyle,
  TargetDuration,
  ThreadPost,
  VideoRecord,
} from "@/types";
import { request } from "./client";

export const threadsApi = {
  // Crawl & Sources
  startCrawl: (body: unknown) => request<JobInfo>("/api/crawl", { method: "POST", json: body }),
  getKeywords: () => request<{ word: string; count: number; avg_likes?: number }[]>("/api/keywords"),
  getSources: () =>
    request<{
      sources: { username: string; last_crawled?: string; posts?: number; fresh?: number; avg_likes?: number }[];
      suggested: { username: string; posts: number }[];
    }>("/api/sources"),
  addSource: (username: string) =>
    request<{ ok: boolean; username: string }>("/api/sources", { method: "POST", json: { username } }),
  removeSource: (username: string) =>
    request<{ ok: boolean }>(`/api/sources/${encodeURIComponent(username)}`, { method: "DELETE" }),

  // Library
  getQueries: () => request<{ query: string; count: number }[]>("/api/queries"),
  getPosts: (params: URLSearchParams) =>
    request<{ items: ThreadPost[]; total: number; starred: number }>(`/api/posts?${params.toString()}`),
  getPost: (code: string) => request<ThreadPost>(`/api/posts/${code}`),
  starPost: (code: string, starred: boolean) =>
    request<{ ok: boolean; starred: number }>(`/api/posts/${code}/star`, { method: "PUT", json: { starred } }),
  deletePost: (code: string) => request<{ ok: boolean }>(`/api/posts/${code}`, { method: "DELETE" }),
  deleteUnstarredPosts: () => request<{ ok: boolean; deleted: number }>("/api/posts", { method: "DELETE" }),
  bulkDeletePosts: (codes: string[]) =>
    request<{ ok: boolean; deleted: number }>("/api/posts/bulk-delete", { method: "POST", json: { codes } }),
  bulkStarPosts: (codes: string[], starred: boolean) =>
    request<{ ok: boolean; updated: number; starred: number }>("/api/posts/bulk-star", {
      method: "POST",
      json: { codes, starred },
    }),

  // AI Director & Pacing
  aiDirect: (body: {
    post_code?: string;
    raw_post_username?: string;
    raw_post_text?: string;
    raw_comments_text?: string;
    extra_instruction?: string;
    target_duration?: TargetDuration;
    story_style?: StoryStyle;
    two_pass_polish?: boolean;
    template_id?: string | null;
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

  // Videos
  getVideos: () => request<VideoRecord[]>("/api/videos"),
  rescheduleVideo: (id: number, publish_at: string | null) =>
    request<{ ok: boolean }>(`/api/videos/${id}`, { method: "PATCH", json: { publish_at } }),
  openVideoFolder: (id: number) => request<{ ok: boolean }>(`/api/videos/${id}/open`, { method: "POST" }),
  deleteVideo: (id: number) => request<{ ok: boolean }>(`/api/videos/${id}`, { method: "DELETE" }),
};
