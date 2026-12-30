"""AI Fusion Director: 2-Pass Writer -> Critic & Polisher for high-retention Affiliate scripts."""

from __future__ import annotations

import json
import random
import re
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field

from core import ai_runner, catalog, config as app_config, prompt_library, sanitizer, tts
from core.director_presets import (
    DEFAULT_STORY_STYLE,
    DEFAULT_TARGET_DURATION,
    StoryStyle,
    TargetDuration,
    count_tts_words,
    format_banned_phrases,
    get_duration_spec,
    run_two_pass_structured,
)
from core.spec import new_id
from ..ingest import ProductSource, load_product_source
from ..paths import get_product_paths
from .claim_checker import check_risky_claims
from .prompts import AFFILIATE_PASS1_ID, AFFILIATE_PASS2_ID, get_affiliate_style_guide


class AffiliateSceneDraft(BaseModel):
    id: str = Field(default_factory=new_id)
    beat: Literal["hook", "context", "fact", "con", "cta"] = "context"
    label: str = Field(description="Nhãn pill ngắn tối đa 22-28 ký tự (vd: 'Cảnh báo trước khi mua', '★ 4.6 Review thật', 'Điểm trừ cần biết', 'Giá hôm nay: 105k')")
    display_text: str = Field(description="Phụ đề ngắn tối đa 2 dòng sạch (không che sản phẩm)")
    tts_text: str = Field(description="Văn bản đọc TTS đồng bộ 1-1 với display_text, giữ dấu tiếng Việt rõ ràng, phiên âm giá kiểu '105k' -> 'một trăm lẻ năm nghìn'")
    voice_role: Literal["narrator", "comment_male_1", "comment_female_1"] = "narrator"
    voice_override: str | None = None
    meme_id: str | None = None
    meme_trigger: Literal["after_tts", "end", "start"] = "after_tts"
    sfx_id: str | None = None
    image_rel_path: str | None = None
    zoom_end: float = Field(1.08, ge=1.0, le=1.20)
    blur_bg: bool = True
    fg_width_frac: float = Field(0.80, ge=0.70, le=0.95)


class AffiliateExtraText(BaseModel):
    id: str = Field(default_factory=new_id)
    scene_id: str
    text: str
    position: Literal["top-center", "top-left", "top-right", "middle-center", "bottom-center"] = "top-center"
    y_pct: float | None = Field(None, ge=0.05, le=0.88)
    bg_color: str = "#111111CC"
    text_color: str = "#FFFFFF"


class AffiliateSubtitleStyle(BaseModel):
    font_size: int = Field(44, ge=30, le=56)
    text_color: str = "#FFFFFF"
    bg_color: str = "#0A0A0C"
    bg_alpha: float = Field(0.65, ge=0.0, le=0.95)
    y_pct: float = Field(0.68, ge=0.45, le=0.82)
    show_badge: bool = True
    badge_bg_color: str = "#111111CC"
    badge_text_color: str = "#FFFFFF"
    badge_y_pct: float = Field(0.11, ge=0.06, le=0.25)


class AffiliateAiPlan(BaseModel):
    title: str
    bgm_mood: Literal["funny_upbeat", "drama_tension", "chill", "sad"] = "funny_upbeat"
    bgm_id: str | None = None
    cta_text: str = Field(description="Dòng banner CTA ngắn cuối video (có giá đã xác nhận)")
    caption: str = Field(
        default="",
        description="Caption ngắn tự nhiên kiểu người dùng thật chia sẻ, có câu hỏi nhẹ hoặc nhắc xem giỏ hàng, KHÔNG vi phạm chính sách TikTok Shop",
    )
    hashtags: list[str] = Field(
        default_factory=list,
        description="3-5 hashtag đúng tên/ngành hàng sản phẩm, KHÔNG dùng #fyp #xuhuong #viral",
    )
    hook_candidates: list[str] = Field(
        default_factory=list,
        description="3 phương án Hook 3 giây đầu (≤15 từ, tạo Open Loop, không mùi quảng cáo); chọn phương án mạnh nhất làm Scene 1",
    )
    scenes: list[AffiliateSceneDraft] = Field(min_length=3, max_length=10)


class AffiliateScriptDraft(BaseModel):
    schema_version: Literal["1.0"] = "1.0"
    product_id: str
    product_name: str
    confirmed_price_today: str = ""
    title: str
    bgm_mood: Literal["funny_upbeat", "drama_tension", "chill", "sad"] = "funny_upbeat"
    bgm_path: str | None = None
    bgm_volume: float = Field(0.16, ge=0.0, le=0.40)
    sfx_volume: float = Field(0.28, ge=0.0, le=1.0)
    auto_ducking: bool = False
    speed: float = Field(1.06, ge=0.85, le=1.35)
    gap: float = Field(0.25, ge=0.05, le=1.5)
    watermark_override: str | None = None
    cta_text: str = ""
    cta_bg_color: str = "#F59E0BE8"
    cta_text_color: str = "#111111"
    cta_position: Literal["bottom-left", "bottom-center", "bottom-right"] = "bottom-left"
    cta_y_pct: float = Field(0.77, ge=0.65, le=0.86)
    subtitle_style: AffiliateSubtitleStyle = Field(default_factory=AffiliateSubtitleStyle)
    extra_texts: list[AffiliateExtraText] = Field(default_factory=list)
    caption: str = ""
    hashtags: list[str] = Field(default_factory=list)
    target_duration: TargetDuration = DEFAULT_TARGET_DURATION
    story_style: StoryStyle = DEFAULT_STORY_STYLE
    scenes: list[AffiliateSceneDraft]


_PRICE_K_RE = re.compile(r"\b(\d{1,4})\s*[kK]\b")


def _normalize_affiliate_tts(text: str) -> str:
    """Ensure compact prices like '105k' are read naturally in Vietnamese while keeping accents intact."""
    s = (text or "").strip()
    s = _PRICE_K_RE.sub(lambda m: f"{m.group(1)} nghìn", s)
    return s


def _normalize_hashtags(raw: list[str] | None) -> list[str]:
    banned = {"#fyp", "#xuhuong", "#viral"}
    out: list[str] = []
    seen: set[str] = set()
    for item in raw or []:
        tag = str(item).strip().replace(" ", "")
        if not tag:
            continue
        if not tag.startswith("#"):
            tag = f"#{tag}"
        low = tag.lower()
        if low in banned or low in seen:
            continue
        seen.add(low)
        out.append(tag)
        if len(out) >= 5:
            break
    return out


def _build_fusion_prompt(
    src: ProductSource,
    cat_compact: dict,
    extra_instruction: str = "",
    *,
    target_duration: TargetDuration = DEFAULT_TARGET_DURATION,
    story_style: StoryStyle = DEFAULT_STORY_STYLE,
    template_id: str | None = None,
    store_path: Path | None = None,
) -> str:
    payload = {
        "product_name": src.product_name,
        "confirmed_price_today": src.confirmed_price_today or "Chưa chốt giá (nhắc check giỏ hàng)",
        "threads_genz_notes": src.threads_notes[:15],
        "tiktok_shop_facts": src.shop_facts[:15],
        "tiktok_shop_reviews": src.shop_reviews[:15],
        "assets_catalog": cat_compact,
    }
    extra = f"\nGhi chú thêm của user: {extra_instruction.strip()}\n" if extra_instruction.strip() else ""
    spec = get_duration_spec(target_duration)
    style_guide = get_affiliate_style_guide(story_style, store_path=store_path)
    tpl_id = (template_id or "").strip() or AFFILIATE_PASS1_ID
    kwargs = {"store_path": store_path} if store_path is not None else {}
    return prompt_library.render_template(
        tpl_id,
        {
            "style_guide": style_guide,
            "word_range": spec.word_range,
            "sec_range": spec.sec_range,
            "scene_range": spec.scene_range,
            "banned_phrases": format_banned_phrases(),
            "extra_instruction": extra,
            "payload_json": json.dumps(payload, ensure_ascii=False, separators=(",", ":")),
        },
        **kwargs,
    )


def _build_fusion_critic_prompt(
    draft_plan: AffiliateAiPlan,
    src: ProductSource,
    cat_compact: dict,
    extra_instruction: str = "",
    *,
    target_duration: TargetDuration = DEFAULT_TARGET_DURATION,
    story_style: StoryStyle = DEFAULT_STORY_STYLE,
    store_path: Path | None = None,
) -> str:
    payload = {
        "source_data": {
            "product_name": src.product_name,
            "confirmed_price_today": src.confirmed_price_today or "Chưa chốt giá (nhắc check giỏ hàng)",
            "threads_genz_notes": src.threads_notes[:15],
            "tiktok_shop_facts": src.shop_facts[:15],
            "tiktok_shop_reviews": src.shop_reviews[:15],
        },
        "assets_catalog": cat_compact,
    }
    extra = f"\nGhi chú thêm của user: {extra_instruction.strip()}\n" if extra_instruction.strip() else ""
    spec = get_duration_spec(target_duration)
    style_guide = get_affiliate_style_guide(story_style, store_path=store_path)
    draft_words = count_tts_words(draft_plan.scenes)
    draft_json = json.dumps(draft_plan.model_dump(), ensure_ascii=False, separators=(",", ":"))
    kwargs = {"store_path": store_path} if store_path is not None else {}
    return prompt_library.render_template(
        AFFILIATE_PASS2_ID,
        {
            "word_range": spec.word_range,
            "sec_range": spec.sec_range,
            "draft_words": str(draft_words),
            "style_guide": style_guide,
            "banned_phrases": format_banned_phrases(),
            "extra_instruction": extra,
            "draft_json": draft_json,
            "payload_json": json.dumps(payload, ensure_ascii=False, separators=(",", ":")),
        },
        **kwargs,
    )


def generate_fusion_draft(
    product_id: str,
    *,
    extra_instruction: str = "",
    target_duration: TargetDuration = DEFAULT_TARGET_DURATION,
    story_style: StoryStyle = DEFAULT_STORY_STYLE,
    two_pass_polish: bool = True,
    template_id: str | None = None,
    base_dir: Path | None = None,
    runner_fn=None,
) -> dict:
    src = load_product_source(product_id, base_dir=base_dir)
    if not src:
        raise ValueError(f"Chưa có dữ liệu nguồn cho sản phẩm '{product_id}'. Hãy nhập nguồn Threads / Shop trước.")
    if not (src.threads_notes or src.shop_facts or src.shop_reviews):
        raise ValueError("Dữ liệu nguồn còn trống.")

    cfg = app_config.load_config()
    cat = catalog.load_catalog()
    cat_compact = catalog.compact_for_prompt(cat)
    prompt = _build_fusion_prompt(
        src,
        cat_compact,
        extra_instruction,
        target_duration=target_duration,
        story_style=story_style,
        template_id=template_id,
    )

    def _invoke(p: str) -> AffiliateAiPlan:
        if runner_fn is not None:
            return runner_fn(p)
        return ai_runner.run_structured_json(
            p,
            AffiliateAiPlan,
            cfg,
            schema_name="affiliate_fusion_schema",
            preferred_key="scenes",
        )

    plan, pass_meta = run_two_pass_structured(
        pass1_fn=lambda: _invoke(prompt),
        pass2_prompt_builder=lambda draft_plan: _build_fusion_critic_prompt(
            draft_plan,
            src,
            cat_compact,
            extra_instruction,
            target_duration=target_duration,
            story_style=story_style,
        ),
        pass2_fn=_invoke,
        two_pass_polish=two_pass_polish,
        label="affiliate_fusion_director",
    )

    bgm_by_id = {b.id: b for b in cat.bgm}
    chosen_bgm = bgm_by_id.get(plan.bgm_id) if plan.bgm_id else None
    if chosen_bgm is None:
        matches = [b for b in cat.bgm if b.mood == plan.bgm_mood]
        chosen_bgm = random.choice(matches) if matches else (cat.bgm[0] if cat.bgm else None)

    cleaned_scenes: list[AffiliateSceneDraft] = []
    for sc in plan.scenes:
        disp = sanitizer.sanitize_display_text(sc.display_text)
        read = _normalize_affiliate_tts(sc.tts_text.strip() or tts.normalize_for_speech(disp))
        short_label = " ".join((sc.label or "").split()).strip()
        if len(short_label) > 28:
            cut = short_label[:27].rsplit(" ", 1)[0].strip() or short_label[:27].strip()
            short_label = f"{cut}…"
        cleaned_scenes.append(
            sc.model_copy(
                update={
                    "label": short_label,
                    "display_text": disp,
                    "tts_text": read,
                    "meme_id": None,
                }
            )
        )

    draft = AffiliateScriptDraft(
        product_id=src.product_id,
        product_name=src.product_name,
        confirmed_price_today=src.confirmed_price_today,
        title=plan.title.strip(),
        bgm_mood=plan.bgm_mood,
        bgm_path=chosen_bgm.file_path if chosen_bgm else None,
        cta_text=sanitizer.sanitize_display_text(plan.cta_text),
        caption=sanitizer.sanitize_display_text(plan.caption),
        hashtags=_normalize_hashtags(plan.hashtags),
        target_duration=target_duration,
        story_style=story_style,
        scenes=cleaned_scenes,
    )
    save_draft(draft, base_dir=base_dir)
    summary = summarize_draft(draft)
    summary["stats"]["target_duration"] = target_duration
    summary["stats"]["story_style"] = story_style
    summary["stats"]["two_pass_used"] = pass_meta["two_pass_used"]
    summary["stats"]["pass2_fallback"] = pass_meta["pass2_fallback"]
    if pass_meta.get("pass2_fallback"):
        summary["warnings"].append({
            "type": "pass2_fallback",
            "message": "Bước 2 (chuốt kịch bản & duyệt chính sách) gặp lỗi/timeout — đã tự động giữ kết quả bước 1.",
        })
    return summary


def save_draft(draft: AffiliateScriptDraft, *, base_dir: Path | None = None) -> AffiliateScriptDraft:
    paths = get_product_paths(draft.product_id, base_dir=base_dir)
    paths.ensure_dirs()
    tmp = paths.script_draft_json.with_suffix(".tmp")
    tmp.write_text(draft.model_dump_json(indent=2) + "\n", encoding="utf-8")
    tmp.replace(paths.script_draft_json)
    return draft


def load_draft(product_id: str, *, base_dir: Path | None = None) -> AffiliateScriptDraft | None:
    paths = get_product_paths(product_id, base_dir=base_dir)
    if not paths.script_draft_json.exists():
        return None
    return AffiliateScriptDraft.model_validate_json(paths.script_draft_json.read_text(encoding="utf-8"))


def summarize_draft(draft: AffiliateScriptDraft) -> dict:
    raw_scenes = [s.model_dump() for s in draft.scenes]
    total_words = sum(len(s.tts_text.split()) for s in draft.scenes)
    claims = [c.model_dump() for c in check_risky_claims(raw_scenes)]
    spec = get_duration_spec(draft.target_duration)
    warnings: list[dict] = []
    if total_words < spec.min_words or total_words > spec.max_words:
        warnings.append({
            "type": "word_count",
            "message": f"Tổng số từ là {total_words} (mục tiêu Affiliate {spec.word_range} từ / {spec.sec_range}).",
        })
    if not draft.confirmed_price_today.strip():
        warnings.append({
            "type": "missing_price",
            "message": "Chưa xác nhận 'Giá hôm nay' — bắt buộc xác nhận trước khi render.",
        })
    for idx, sc in enumerate(draft.scenes, start=1):
        diff = sanitizer.display_vs_tts_diff(sc.display_text, sc.tts_text)
        if diff > sanitizer.TEXT_MISMATCH_THRESHOLD:
            warnings.append({
                "type": "text_mismatch",
                "scene_id": sc.id,
                "message": f"Cảnh #{idx}: TTS lệch {int(diff * 100)}% so với display_text.",
            })
    return {
        "draft": draft.model_dump(),
        "stats": {
            "word_count": total_words,
            "estimated_duration": round(max(12.0, total_words / 3.0 + len(draft.scenes) * 0.4), 1),
            "scene_count": len(draft.scenes),
        },
        "risky_claims": claims,
        "warnings": warnings,
    }
