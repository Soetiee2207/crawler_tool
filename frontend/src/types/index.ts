export interface MediaItem {
  type: "image" | "video";
  url?: string;
  path?: string;
  src?: string | null;
}

export interface ReplyPost {
  code: string;
  username: string;
  user_verified: boolean;
  text: string;
  published_at?: string | null;
  like_count: number;
  reply_count: number;
  repost_count: number;
  reply_to_username?: string | null;
  thread_code?: string | null;
  depth?: number;
  reply_parent?: string | null;
  avatar_path?: string | null;
  avatar_src?: string | null;
  media: MediaItem[];
  badge?: string | null;
}

export interface ThreadPost extends ReplyPost {
  url: string;
  query?: string | null;
  starred: boolean;
  crawled_at?: string;
  replies?: ReplyPost[];
}

export interface Anchor {
  seg: string | null;
  offset: number;
  edge?: "start" | "end";
}

export interface Segment {
  id: string;
  post_code: string;
  kind: "post" | "reply";
  code: string;
  username: string;
  avatar_path?: string | null;
  verified: boolean;
  reply_to?: string | null;
  display_text: string;
  read_text: string;
  published_at?: string | null;
  likes?: number | null;
  replies?: number | null;
  reposts?: number | null;
  image_path?: string | null;
  page_label?: string | null;
  badge?: string | null;
  hold: number;
  silent?: number | null;
  scale: number;
  dx: number;
  dy: number;
  crop: [number, number, number, number];
  voice?: string | null;
}

export type Position =
  | "top-left"
  | "top-center"
  | "top-right"
  | "middle-left"
  | "middle-center"
  | "middle-right"
  | "bottom-left"
  | "bottom-center"
  | "bottom-right";

export type MemeTrigger = "after_tts" | "end" | "start";

export interface MemeItem {
  id: string;
  path: string;
  anchor: Anchor;
  trigger?: MemeTrigger | null;
  duration?: number | null;
  position: Position;
  size: number;
  volume: number;
  chroma?: boolean | null;
}

export interface SfxItem {
  id: string;
  path: string;
  anchor: Anchor;
  category?: "transition" | "reaction";
  duration?: number | null;
  volume: number;
}

export interface TextItem {
  id: string;
  text: string;
  anchor: Anchor;
  duration?: number | null;
  position: "top" | "middle" | "bottom";
}

export interface MusicItem {
  id: string;
  path: string;
  start: number;
  end?: number | null;
  volume: number;
}

export interface Background {
  path: string;
  start: number;
}

export interface AntiDupConfig {
  enabled: boolean;
  zoom_min?: number;
  zoom_max?: number;
  brightness_delta?: number;
  contrast_delta?: number;
  saturation_delta?: number;
  allow_hflip: boolean;
  seed?: number | null;
}

export interface OverlayItem {
  id: string;
  type: "badge" | "cta_banner" | "price_tag" | "image" | "text";
  position: Position;
  start: number;
  end?: number | null;
  anchor_seg?: string | null;
  y_pct?: number | null;
  text: string;
  asset_path?: string | null;
  bg_color: string;
  text_color: string;
}

export interface Project {
  id: string;
  name: string;
  post_codes: string[];
  posts?: Record<string, { replies: string[] }>;
  segments: Segment[];
  texts: TextItem[];
  memes: MemeItem[];
  sfx: SfxItem[];
  music: MusicItem[];
  background: Background;
  voice: string;
  precision: "fp32" | "int8";
  speed: number;
  gap: number;
  silent: number;
  theme: "light" | "dark";
  auto_ducking: boolean;
  lock_meme_duration: boolean;
  wait_for_memes?: boolean;
  hide_card_during_meme?: boolean;
  mute_meme_audio_during_tts?: boolean;
  watermark?: string | null;
  anti_dup?: AntiDupConfig | null;
  card_layout_preset?: "center" | "top_compact" | "bottom_compact" | "visual_subtitle";
  subtitle_style?: AffiliateSubtitleStyle | null;
  overlays?: OverlayItem[];
  caption?: string;
  hashtags?: string[];
  keep_posts?: boolean;
  publish_at?: string | null;
}

export interface ProjectSummary {
  id: string;
  name: string;
  posts: number;
  post_codes?: string[];
  segments: number;
  memes: number;
  sfx: number;
  usernames: string[];
  preview: string;
  publish_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface MaterialItem {
  path: string;
  name: string;
  category: string;
  duration: number;
  key?: string | null;
  width?: number | null;
  height?: number | null;
  has_audio?: boolean;
}

export interface MaterialsBundle {
  backgrounds: MaterialItem[];
  music: MaterialItem[];
  memes: MaterialItem[];
  sfx: MaterialItem[];
}

export interface VoiceInfo {
  id: string;
  label: string;
  gender?: string;
  region?: string;
  featured: number;
}

export interface AppConfig {
  watermark_text: string;
  encoder: "auto" | "nvenc" | "cpu";
  ai_model: string;
  ai_effort: "low" | "medium" | "high";
  ai_timeout: number;
  default_theme: "light" | "dark";
  auto_ducking: boolean;
  default_voice: string;
  anti_dup_enabled: boolean;
  anti_dup_hflip: boolean;
  resolved_default_voice?: string;
  nvenc_available?: boolean;
}

export interface StorageStats {
  project_root: string;
  data_dir: string;
  videos_bytes: number;
  videos_label: string;
  library_bytes: number;
  library_label: string;
  cache_temp_bytes: number;
  cache_temp_label: string;
  hf_model_bytes: number;
  hf_model_label: string;
  total_bytes: number;
  total_label: string;
}

export interface JobInfo {
  id: number;
  kind: string;
  queue_name?: string;
  title: string;
  status: "queued" | "running" | "done" | "failed" | "error" | "cancelled";
  progress: number;
  message: string;
  detail: string[];
  log?: [number, string][];
  result?: Record<string, unknown>;
  error?: string | null;
  can_retry?: boolean;
}

export interface VideoRecord {
  id: number;
  post_code: string;
  title: string;
  path: string;
  thumb_path: string;
  url: string | null;
  thumb_url: string | null;
  folder: string;
  duration: number;
  publish_at?: string | null;
  created_at: string;
  config?: {
    caption?: string;
    hashtags?: string[];
    [key: string]: unknown;
  };
}

export type BgmMood = "funny_upbeat" | "drama_tension" | "chill" | "sad";

export interface VoiceRole {
  voice_id: string;
  gender: "male" | "female";
  role: string;
}

export interface BgmAsset {
  id: string;
  file_path: string;
  mood: BgmMood;
}

export interface MemeAsset {
  id: string;
  file_path: string;
  context: string;
  default_duration: number;
  has_chroma?: boolean;
  has_audio?: boolean;
  quality_flag?: "ok" | "opaque_box";
}

export interface SfxAsset {
  id: string;
  file_path: string;
  context: string;
  category?: "transition" | "reaction";
}

export interface AssetCatalog {
  version: number;
  voices: Record<string, VoiceRole>;
  bgm: BgmAsset[];
  memes: MemeAsset[];
  sfx: SfxAsset[];
}

export interface AiWarning {
  type: string;
  seg_id?: string | null;
  lines?: number;
  message: string;
}

export type TargetDuration = "short" | "standard" | "deep";
export type StoryStyle = "auto" | "drama_story" | "sarcastic_roast" | "debate_2_sides" | "deep_insight";

export interface DirectorOptions {
  target_duration: TargetDuration;
  story_style: StoryStyle;
  two_pass_polish: boolean;
  template_id?: string | null;
}

export type TemplateStage = "pass1" | "pass2" | "style";

export interface PromptTemplate {
  id: string;
  scope: string;
  stage: TemplateStage;
  name: string;
  description: string;
  placeholders: string[];
  content: string;
  is_builtin: boolean;
  is_customized: boolean;
  updated_at?: number | null;
}

export interface AiDirectResult {
  plan: {
    title: string;
    bgm_mood: BgmMood;
    bgm_id?: string | null;
    caption?: string;
    hashtags?: string[];
    hook_candidates?: string[];
    scenes: unknown[];
  };
  project: Project;
  stats: {
    word_count: number;
    estimated_duration: number;
    scene_count: number;
    bgm_mood: BgmMood;
    vision_images_sent?: number;
    target_duration?: TargetDuration;
    story_style?: StoryStyle;
    two_pass_used?: boolean;
    pass2_fallback?: boolean;
  };
  warnings: AiWarning[];
}

export interface PacingItem {
  seg_id: string;
  index: number;
  url: string | null;
  audio_duration: number;
  effective_duration: number;
  too_long: boolean;
  lines: number;
  too_many_lines: boolean;
  text_diff_ratio?: number;
  text_mismatch?: boolean;
}

export interface PreflightReport {
  predicted_total_duration: number;
  last_tts_end_time: number;
  trailing_gap: number;
  scenes: {
    scene_id: string;
    index: number;
    tts_duration: number;
    tts_end?: number;
    meme_id: string | null;
    meme_trigger: string | null;
    meme_start?: number | null;
    audio_owner_after_tts?: "meme_audio" | "reaction_sfx" | "none";
    word_count: number;
    display_vs_tts_diff: number;
    display_vs_tts_diff_warning: boolean;
    card_lines: number;
  }[];
  audio_peaks: {
    kind: string;
    id: string;
    path: string;
    source_peak_db: number | null;
    target_lufs: number;
    muted_during_tts: boolean;
  }[];
  geometry: {
    watermark_bbox: number[] | null;
    overlaps: { pair: string }[];
  };
  warnings: AiWarning[];
  ok: boolean;
}

export interface AffiliateProduct {
  product_id: string;
  name: string;
  confirmed_price_today: string;
  vault_pending?: number;
  vault_approved?: number;
}

export interface ReviewMediaCandidate {
  url: string;
  media_type: "video" | "image";
  poster_url?: string | null;
  width?: number | null;
  height?: number | null;
  duration?: number | null;
  downloaded_id?: string | null;
}

export interface ShopReviewRecord {
  review_id: string;
  reviewer_name: string;
  reviewer_handle: string;
  rating?: number | null;
  sku_info?: string;
  text: string;
  created_at?: string;
  media: ReviewMediaCandidate[];
}

export interface AffiliateVaultItem {
  video_id: string;
  source_type: "crawled" | "self_shot" | "shop_review";
  source_url?: string | null;
  creator_handle: string;
  caption: string;
  duration: number;
  width: number;
  height: number;
  status: "pending" | "contacted" | "approved" | "rejected" | "self_shot";
  file_rel_path?: string;
  file_url: string;
  thumb_url?: string | null;
  proof_url?: string | null;
  permission_note: string;
  trim_ranges: [number, number][];
  media_type?: "video" | "image";
  review_id?: string | null;
  review_text?: string;
  review_rating?: number | null;
  selected_for_render?: boolean;
}

export interface AffiliateExtraText {
  id: string;
  scene_id: string;
  text: string;
  position: "top-center" | "top-left" | "top-right" | "middle-center" | "bottom-center";
  y_pct?: number | null;
  bg_color: string;
  text_color: string;
}

export interface AffiliateSubtitleStyle {
  font_size: number;
  text_color: string;
  bg_color: string;
  bg_alpha: number;
  y_pct: number;
  show_badge: boolean;
  badge_bg_color: string;
  badge_text_color: string;
  badge_y_pct: number;
}

export interface AffiliateSceneDraft {
  id: string;
  beat: "hook" | "context" | "fact" | "con" | "cta";
  label: string;
  display_text: string;
  tts_text: string;
  voice_role: "narrator" | "comment_male_1" | "comment_female_1";
  voice_override?: string | null;
  meme_id?: string | null;
  meme_trigger: "after_tts" | "end" | "start";
  sfx_id?: string | null;
  image_rel_path?: string | null;
  zoom_end?: number;
  blur_bg?: boolean;
  fg_width_frac?: number;
}

export interface AffiliateDraftSummary {
  draft: {
    product_id: string;
    product_name: string;
    confirmed_price_today: string;
    title: string;
    bgm_mood: BgmMood;
    bgm_path?: string | null;
    bgm_volume?: number;
    sfx_volume?: number;
    auto_ducking?: boolean;
    speed?: number;
    gap?: number;
    watermark_override?: string | null;
    cta_text: string;
    cta_bg_color?: string;
    cta_text_color?: string;
    cta_position?: "bottom-left" | "bottom-center" | "bottom-right";
    cta_y_pct?: number;
    subtitle_style?: AffiliateSubtitleStyle;
    extra_texts?: AffiliateExtraText[];
    caption?: string;
    hashtags?: string[];
    target_duration?: TargetDuration;
    story_style?: StoryStyle;
    scenes: AffiliateSceneDraft[];
  };
  stats: {
    word_count: number;
    estimated_duration: number;
    scene_count: number;
    target_duration?: TargetDuration;
    story_style?: StoryStyle;
    two_pass_used?: boolean;
    pass2_fallback?: boolean;
  };
  risky_claims: {
    scene_index: number;
    scene_id: string;
    field: string;
    matched_phrase: string;
    category: string;
    severity: string;
    suggestion: string;
  }[];
  warnings: { type: string; scene_id?: string; message: string }[];
}

export interface AffiliateReviewMediaItem {
  id: string;
  review_id: string;
  author_name: string;
  author_handle: string;
  rating?: number | null;
  review_text: string;
  media_type: "video" | "image";
  source_url: string;
  poster_url: string;
  local_path: string;
  vault_video_id: string;
  status: "remote" | "downloaded" | "failed";
  selected_as_broll: boolean;
  permission_noted: boolean;
  error?: string;
}

export interface AffiliateProductDetail {
  product: AffiliateProduct;
  source: {
    product_id: string;
    product_name: string;
    confirmed_price_today: string;
    shop_url?: string;
    source_url?: string;
    threads_notes: string[];
    shop_facts: string[];
    shop_reviews: string[];
    structured_reviews?: ShopReviewRecord[];
    review_media?: AffiliateReviewMediaItem[];
  } | null;
  draft: AffiliateDraftSummary | null;
  vault: AffiliateVaultItem[];
}

