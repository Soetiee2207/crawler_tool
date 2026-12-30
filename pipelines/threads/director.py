"""Threads AI Script Director: gọi `agy` CLI 1 lần trả về Structured JSON kịch bản và dựng Project nháp."""

from __future__ import annotations

import json
import logging
import random
import re
import tempfile
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field

from core import ai_runner, catalog, config as app_config, image_sheet, media, prompt_library, sanitizer, tts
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
from core.spec import Anchor, Background, MemeItem, MusicItem, Segment, SfxItem, new_id
from .prompts import THREADS_PASS1_ID, THREADS_PASS2_ID, get_threads_style_guide
from .script_builder import first_image
from .spec_adapter import Project

log = logging.getLogger(__name__)

MAX_COMMENT_IMAGES = 10
MAX_TEXT_ONLY_COMMENTS = 15
MAX_COMMENT_CHARS = 200


class AIScriptScene(BaseModel):
    source_type: Literal["post", "comment"]
    source_code: str = Field(description="Mã source_code của bài gốc hoặc comment được chọn")
    username: str = Field(description="Tên tài khoản (không có @)")
    display_text: str = Field(description="Văn bản sạch hiển thị lên thẻ (tối đa 3-5 dòng, không Markdown, không URL)")
    tts_text: str = Field(description="Văn bản tối ưu cho giọng đọc TTS tiếng Việt (phiên âm viết tắt, số, teencode)")
    voice_role: Literal[
        "narrator",
        "comment_male_1",
        "comment_female_1",
        "comment_male_2",
        "comment_female_2",
    ]
    use_original_image: bool = Field(False, description="True nếu scene (bài gốc hoặc bình luận) có ảnh đính kèm muốn hiện trên thẻ")
    meme_id: str | None = Field(None, description="ID meme từ catalog hoặc null")
    meme_trigger: Literal["after_tts", "end", "start"] = Field(
        "after_tts",
        description="after_tts = chạy ngay sau khi đọc hết câu; end = chạy ở 35% cuối câu; start = đầu scene",
    )
    meme_duration: float | None = Field(None, description="Thời lượng meme từ 1.2 đến 2.2 giây, hoặc null")
    sfx_id: str | None = Field(None, description="ID sfx từ catalog hoặc null")


class AIScriptPlan(BaseModel):
    title: str = Field(description="Tiêu đề ngắn 5-8 từ cho video")
    bgm_mood: Literal["funny_upbeat", "drama_tension", "chill", "sad"]
    bgm_id: str | None = Field(None, description="ID nhạc nền trong catalog khớp với bgm_mood")
    caption: str = Field(
        default="",
        description="Caption đăng TikTok 1-2 dòng ngắn, kết bằng 1 câu hỏi mở kích thích người xem tranh luận/comment",
    )
    hashtags: list[str] = Field(
        default_factory=list,
        description="3-5 hashtag tiếng Việt không dấu hoặc có dấu đúng chủ đề video, KHÔNG dùng hashtag rác như #fyp #xuhuong #viral",
    )
    hook_candidates: list[str] = Field(
        default_factory=list,
        description="3 phương án câu Hook 3 giây đầu (≤15 từ, tạo Open Loop); chọn phương án mạnh nhất làm mở đầu Scene 1",
    )
    scenes: list[AIScriptScene] = Field(min_length=1, max_length=14)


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


class RawCommentInput(BaseModel):
    code: str = ""
    username: str = "an_danh"
    text: str
    likes: int = 0


class DirectRequest(BaseModel):
    post_code: str | None = None
    raw_post_username: str = "tac_gia"
    raw_post_text: str = ""
    raw_comments: list[RawCommentInput] = Field(default_factory=list)
    raw_comments_text: str = ""
    extra_instruction: str = ""
    max_comment_images: int = Field(MAX_COMMENT_IMAGES, ge=0, le=10)
    use_vision: bool = True
    target_duration: TargetDuration = DEFAULT_TARGET_DURATION
    story_style: StoryStyle = DEFAULT_STORY_STYLE
    two_pass_polish: bool = True
    template_id: str | None = None


class PacingCheckRequest(BaseModel):
    segments: list[Segment]
    voice: str = Field(default_factory=lambda: tts.get_default_voice())
    precision: Literal["fp32", "int8"] = "fp32"
    speed: float = Field(1.1, ge=0.7, le=1.8)


class SplitSegmentRequest(BaseModel):
    segment: Segment
    audio_duration: float = Field(gt=0)
    speed: float = Field(1.1, ge=0.7, le=1.8)


def _parse_raw_comments_text(text: str) -> list[RawCommentInput]:
    items: list[RawCommentInput] = []
    for idx, line in enumerate(text.splitlines(), start=1):
        clean = line.strip()
        if not clean:
            continue
        m = re.match(r"^@?([A-Za-z0-9_.]+)\s*[:|-]\s+(.+)$", clean)
        if m:
            uname, body = m.group(1), m.group(2).strip()
        else:
            uname, body = f"binh_luan_{idx}", clean
        items.append(RawCommentInput(code=f"raw_c_{idx}", username=uname, text=body, likes=0))
    return items


def _truncate_text(text: str, limit: int = MAX_COMMENT_CHARS) -> str:
    clean = sanitizer.sanitize_display_text(text)
    if len(clean) <= limit:
        return clean
    return clean[: limit - 1].rsplit(" ", 1)[0].rstrip() + "…"


_FILLER_META_RE = re.compile(
    r"^(?:mình gửi ảnh.*|gửi ảnh.*|ảnh đây.*|đây nha.*|hóng|chấm|\.+|4k|xin link|link đâu|up)$",
    re.IGNORECASE,
)


def _is_filler_meta_comment(text: str, has_image: bool) -> bool:
    clean = sanitizer.sanitize_display_text(text).strip()
    if has_image:
        return False
    if not clean:
        return True
    if _FILLER_META_RE.match(clean):
        return True
    return False


def _select_comments_for_director(
    replies: list[dict],
    *,
    post_username: str = "",
    max_images: int = MAX_COMMENT_IMAGES,
    max_text: int = MAX_TEXT_ONLY_COMMENTS,
) -> tuple[list[dict], list[tuple[str, Path]]]:
    """Select up to `max_images` photo-meme comments + `max_text` text comments sorted by likes.

    Excludes replies authored by `post_username` (chủ tus) and pointless filler comments.
    """
    author_low = post_username.strip().lstrip("@").lower()
    img_candidates: list[tuple[dict, Path]] = []
    text_candidates: list[dict] = []

    for r in replies:
        r_user = str(r.get("username") or "").strip().lstrip("@").lower()
        if author_low and r_user == author_low:
            continue
        raw_text = r.get("text") or ""
        img = first_image(r)
        has_img = bool(img and Path(img).is_file())
        if _is_filler_meta_comment(raw_text, has_img):
            continue
        if has_img and img:
            img_candidates.append((r, Path(img)))
        elif raw_text.strip():
            text_candidates.append(r)

    img_candidates.sort(
        key=lambda pair: (
            int(pair[0].get("like_count") or 0),
            int(pair[0].get("reply_count") or 0),
            1 if (pair[0].get("text") or "").strip() else 0,
        ),
        reverse=True,
    )
    selected_imgs = img_candidates[: max(0, max_images)]

    text_candidates.sort(
        key=lambda r: (int(r.get("like_count") or 0), int(r.get("reply_count") or 0)),
        reverse=True,
    )
    selected_texts = text_candidates[: max(0, max_text)]

    comments_payload: list[dict] = []
    labeled_images: list[tuple[str, Path]] = []

    for idx, (r, img_path) in enumerate(selected_imgs, start=1):
        slot = f"M{idx}"
        labeled_images.append((slot, img_path))
        comments_payload.append({
            "source_code": r["code"],
            "username": r["username"],
            "text": _truncate_text(r.get("text") or ""),
            "likes": int(r.get("like_count") or 0),
            "has_image": True,
            "img_slot": slot,
        })

    for r in selected_texts:
        txt = _truncate_text(r.get("text") or "")
        if not txt:
            continue
        comments_payload.append({
            "source_code": r["code"],
            "username": r["username"],
            "text": txt,
            "likes": int(r.get("like_count") or 0),
            "has_image": False,
        })

    return comments_payload, labeled_images


def _build_prompt(
    post_payload: dict,
    comments_payload: list[dict],
    cat_compact: dict,
    extra_instruction: str = "",
    *,
    has_sheet: bool = False,
    target_duration: TargetDuration = DEFAULT_TARGET_DURATION,
    story_style: StoryStyle = DEFAULT_STORY_STYLE,
    template_id: str | None = None,
    store_path: Path | None = None,
) -> str:
    extra = f"\nYêu cầu bổ sung của người dùng: {extra_instruction.strip()}\n" if extra_instruction.strip() else ""
    spec = get_duration_spec(target_duration)
    style_guide = get_threads_style_guide(story_style, store_path=store_path)
    payload_json = json.dumps(
        {
            "post": post_payload,
            "comments": comments_payload,
            "assets_catalog": cat_compact,
        },
        ensure_ascii=False,
        separators=(",", ":"),
    )
    if has_sheet:
        tool_instruction = (
            "NHIỆM VỤ: Gọi `read_file` ĐÚNG 1 LẦN để mở xem file `media_sheet.jpg` trong thư mục hiện tại "
            "(ảnh bài gốc `[POST]` và các ảnh meme bình luận `[M1]..[M10]`, TUYỆT ĐỐI KHÔNG đọc/sửa file nào khác), "
            "rồi trả về 1 JSON hợp lệ đúng schema.\n"
        )
        vision_rule = (
            "   - **Ưu tiên bình luận có ảnh meme (`img_slot`):** Dựa vào nội dung nhìn thấy trong `media_sheet.jpg`, "
            "chỉ chọn bình luận có ảnh meme THỰC SỰ hài hước/đắt giá khớp mạch truyện và đặt `use_original_image: true`. "
            "Với bình luận chỉ có ảnh meme (text gốc rỗng/cụt), được viết 1 câu dẫn ngắn 4–8 từ bám sát nội dung ảnh (KHÔNG tự bịa từ vô nghĩa kiểu '4K'). "
            "Với scene comment ĐÃ CÓ ảnh meme (`has_image: true`), đặt `meme_id: null` (không chèn thêm green-screen meme đè lên)."
        )
    else:
        tool_instruction = (
            "NHIỆM VỤ: Chỉ đọc dữ liệu JSON bên dưới (TUYỆT ĐỐI KHÔNG gọi tool, KHÔNG đọc/sửa file trong workspace) "
            "và trả về 1 JSON hợp lệ đúng schema được yêu cầu.\n"
        )
        vision_rule = (
            "   - Nếu scene đã có ảnh thật (`has_image: true`) ở bài gốc hoặc bình luận, đặt `use_original_image: true` "
            "(với bình luận đã có ảnh meme thì đặt `meme_id: null` để tránh đè meme)."
        )

    tpl_id = (template_id or "").strip() or THREADS_PASS1_ID
    kwargs = {"store_path": store_path} if store_path is not None else {}
    return prompt_library.render_template(
        tpl_id,
        {
            "tool_instruction": tool_instruction,
            "style_guide": style_guide,
            "word_range": spec.word_range,
            "sec_range": spec.sec_range,
            "scene_range": spec.scene_range,
            "banned_phrases": format_banned_phrases(),
            "vision_rule": vision_rule,
            "extra_instruction": extra,
            "payload_json": payload_json,
        },
        **kwargs,
    )


def _build_critic_prompt(
    draft_plan: AIScriptPlan,
    post_payload: dict,
    comments_payload: list[dict],
    cat_compact: dict,
    extra_instruction: str = "",
    *,
    target_duration: TargetDuration = DEFAULT_TARGET_DURATION,
    story_style: StoryStyle = DEFAULT_STORY_STYLE,
    store_path: Path | None = None,
) -> str:
    extra = f"\nYêu cầu bổ sung của người dùng: {extra_instruction.strip()}\n" if extra_instruction.strip() else ""
    spec = get_duration_spec(target_duration)
    style_guide = get_threads_style_guide(story_style, store_path=store_path)
    draft_words = count_tts_words(draft_plan.scenes)
    draft_json = json.dumps(draft_plan.model_dump(), ensure_ascii=False, separators=(",", ":"))
    payload_json = json.dumps(
        {
            "source_data": {
                "post": post_payload,
                "comments": comments_payload,
            },
            "assets_catalog": cat_compact,
        },
        ensure_ascii=False,
        separators=(",", ":"),
    )
    kwargs = {"store_path": store_path} if store_path is not None else {}
    return prompt_library.render_template(
        THREADS_PASS2_ID,
        {
            "word_range": spec.word_range,
            "sec_range": spec.sec_range,
            "draft_words": str(draft_words),
            "style_guide": style_guide,
            "banned_phrases": format_banned_phrases(),
            "extra_instruction": extra,
            "draft_json": draft_json,
            "payload_json": payload_json,
        },
        **kwargs,
    )


def run_agy_director(
    prompt: str,
    cfg: app_config.AppConfig,
    *,
    attach_files: list[Path] | None = None,
) -> AIScriptPlan:
    return ai_runner.run_structured_json(
        prompt,
        AIScriptPlan,
        cfg,
        schema_name="ai_script_schema",
        preferred_key="scenes",
        attach_files=attach_files,
    )


def _pick_random_background(est_duration: float) -> Background:
    bgs = media.list_materials().get("backgrounds", [])
    if not bgs:
        raise RuntimeError("Chưa có video nền trong materials/background_videos/")
    chosen = random.choice(bgs)
    dur = float(chosen.get("duration") or 0)
    max_start = max(0.0, dur - est_duration - 1.0)
    start = round(random.uniform(0.0, max_start), 1) if max_start > 0 else 0.0
    return Background(path=chosen["path"], start=start)


def direct_script(req: DirectRequest, post_data: dict | None = None) -> dict:
    cfg = app_config.load_config()
    cat = catalog.load_catalog()

    labeled_images: list[tuple[str, Path]] = []
    if post_data:
        post_code = post_data["code"]
        first_img = first_image(post_data)
        post_has_img = bool(first_img and Path(first_img).is_file())
        post_payload = {
            "source_code": post_code,
            "username": post_data["username"],
            "text": sanitizer.sanitize_display_text(post_data.get("text", "")),
            "likes": post_data.get("like_count", 0),
            "has_image": post_has_img,
        }
        if post_has_img and first_img:
            post_payload["img_slot"] = "POST"
            labeled_images.append(("POST", Path(first_img)))

        post_author = post_data["username"].strip().lstrip("@").lower()
        all_replies = post_data.get("replies", [])
        comments_payload, comment_imgs = _select_comments_for_director(
            all_replies,
            post_username=post_author,
            max_images=req.max_comment_images,
            max_text=MAX_TEXT_ONLY_COMMENTS,
        )
        labeled_images.extend(comment_imgs)
        src_map = {post_code: post_data, **{r["code"]: r for r in all_replies}}
    else:
        if not req.raw_post_text.strip():
            raise ValueError("Cần chọn bài từ kho hoặc nhập nội dung bài viết")
        post_code = f"raw_{new_id()}"
        post_payload = {
            "source_code": post_code,
            "username": req.raw_post_username.strip().lstrip("@") or "tac_gia",
            "text": sanitizer.sanitize_display_text(req.raw_post_text),
            "likes": 0,
            "has_image": False,
        }
        post_author = post_payload["username"].strip().lstrip("@").lower()
        raw_comments = list(req.raw_comments)
        if req.raw_comments_text.strip():
            raw_comments.extend(_parse_raw_comments_text(req.raw_comments_text))
        comments_payload = [
            {
                "source_code": c.code or f"raw_c_{i}",
                "username": c.username.strip().lstrip("@") or f"user_{i}",
                "text": sanitizer.sanitize_display_text(c.text),
                "likes": c.likes,
            }
            for i, c in enumerate(raw_comments[:30], start=1)
            if c.text.strip()
            and (c.username.strip().lstrip("@").lower() != post_author)
            and not _is_filler_meta_comment(c.text, False)
        ]
        src_map = {
            post_payload["source_code"]: {
                "code": post_payload["source_code"],
                "username": post_payload["username"],
                "text": post_payload["text"],
                "user_verified": False,
                "like_count": 0,
                "reply_count": len(comments_payload),
                "repost_count": 0,
                "media": [],
            },
            **{
                c["source_code"]: {
                    "code": c["source_code"],
                    "username": c["username"],
                    "text": c["text"],
                    "user_verified": False,
                    "like_count": c["likes"],
                    "reply_count": 0,
                    "repost_count": 0,
                    "media": [],
                }
                for c in comments_payload
            },
        }

    vision_images_sent = 0
    compact_cat = catalog.compact_for_prompt(cat)

    def _run_pass1() -> AIScriptPlan:
        nonlocal vision_images_sent
        if req.use_vision and labeled_images:
            ai_runner.TMP_CACHE_DIR.mkdir(parents=True, exist_ok=True)
            with tempfile.TemporaryDirectory(prefix="dir_sheet_", dir=ai_runner.TMP_CACHE_DIR) as sheet_dir:
                sheet_path = image_sheet.build_contact_sheet(
                    labeled_images, Path(sheet_dir) / "media_sheet.jpg"
                )
                if sheet_path and sheet_path.is_file():
                    vision_prompt = _build_prompt(
                        post_payload,
                        comments_payload,
                        compact_cat,
                        req.extra_instruction,
                        has_sheet=True,
                        target_duration=req.target_duration,
                        story_style=req.story_style,
                        template_id=req.template_id,
                    )
                    try:
                        p = run_agy_director(vision_prompt, cfg, attach_files=[sheet_path])
                        vision_images_sent = len(labeled_images)
                        return p
                    except Exception as e:
                        log.warning("AI Director vision lỗi (%s), tự chuyển sang text-only", e)
        text_prompt = _build_prompt(
            post_payload,
            comments_payload,
            compact_cat,
            req.extra_instruction,
            has_sheet=False,
            target_duration=req.target_duration,
            story_style=req.story_style,
            template_id=req.template_id,
        )
        return run_agy_director(text_prompt, cfg)

    def _strip_author_comments_from_plan(p: AIScriptPlan) -> AIScriptPlan:
        if not post_author:
            return p
        kept = []
        for sc in p.scenes:
            src = src_map.get(sc.source_code) or {}
            uname = (src.get("username") or sc.username).strip().lstrip("@").lower()
            if sc.source_type == "comment" and uname == post_author:
                continue
            kept.append(sc)
        return p.model_copy(update={"scenes": kept}) if kept else p

    plan, pass_meta = run_two_pass_structured(
        pass1_fn=_run_pass1,
        pass2_prompt_builder=lambda draft_plan: _build_critic_prompt(
            _strip_author_comments_from_plan(draft_plan),
            post_payload,
            comments_payload,
            compact_cat,
            req.extra_instruction,
            target_duration=req.target_duration,
            story_style=req.story_style,
        ),
        pass2_fn=lambda critic_prompt: run_agy_director(critic_prompt, cfg),
        two_pass_polish=req.two_pass_polish,
        label="threads_director",
    )

    bgm_by_id = {b.id: b for b in cat.bgm}
    meme_by_id = {m.id: m for m in cat.memes}
    sfx_by_id = {s.id: s for s in cat.sfx}
    voice_by_role = cat.voices

    segments: list[Segment] = []
    memes: list[MemeItem] = []
    sfx_items: list[SfxItem] = []

    for idx, sc in enumerate(plan.scenes):
        src = src_map.get(sc.source_code) or (src_map.get(post_code) if sc.source_type == "post" else {})
        sc_username = (src.get("username") or sc.username).strip().lstrip("@")
        # Hard guardrail: không bao giờ đưa bình luận của chính chủ bài viết vào phần comment
        if sc.source_type == "comment" and post_author and sc_username.lower() == post_author:
            continue
        clean_disp = sanitizer.sanitize_display_text(sc.display_text)
        read_txt = sc.tts_text.strip() or tts.normalize_for_speech(clean_disp)
        role_cfg = voice_by_role.get(sc.voice_role)
        default_voice = cfg.default_voice.strip() or tts.get_default_voice()
        voice_id = role_cfg.voice_id if role_cfg and role_cfg.voice_id else default_voice

        src_img = first_image(src) if src else None
        img_path = None
        if idx == 0 and sc.source_type == "post" and post_data:
            img_path = first_image(post_data) if (sc.use_original_image or first_image(post_data)) else None
        elif src_img:
            img_path = src_img

        seg = Segment(
            post_code=post_code,
            kind="post" if sc.source_type == "post" else "reply",
            code=sc.source_code or src.get("code", f"sc_{idx}"),
            username=(src.get("username") or sc.username).lstrip("@"),
            avatar_path=src.get("avatar_path"),
            verified=bool(src.get("user_verified", False)),
            display_text=clean_disp,
            read_text=read_txt,
            published_at=src.get("published_at"),
            likes=src.get("like_count"),
            replies=src.get("reply_count"),
            reposts=src.get("repost_count"),
            image_path=img_path,
            badge=src.get("badge"),
            voice=voice_id,
        )
        split_segs = sanitizer.split_long_segment(seg, max_lines=5)
        segments.extend(split_segs)
        anchor_seg = split_segs[-1]

        meme_has_audio = False
        has_comment_meme_img = sc.source_type == "comment" and bool(img_path)
        if sc.meme_id and sc.meme_id in meme_by_id and not has_comment_meme_img:
            m_asset = meme_by_id[sc.meme_id]
            meme_has_audio = m_asset.has_audio
            try:
                m_src = media.safe_material(m_asset.file_path, "memes")
                m_full = media.probe(m_src)["duration"]
            except Exception:
                m_full = 4.0
            dur = sanitizer.clamp_meme_duration(
                sc.meme_duration or m_asset.default_duration,
                m_full,
                min_sec=1.2,
                max_sec=2.2,
                default_sec=1.8,
            )
            trig: Literal["after_tts", "end", "start"] = "start" if sc.meme_trigger == "start" else "after_tts"
            memes.append(
                MemeItem(
                    path=m_asset.file_path,
                    anchor=Anchor(seg=anchor_seg.id, offset=0.0, edge="start" if trig == "start" else "end"),
                    trigger=trig,
                    duration=dur,
                    position="bottom-center",
                    size=0.62,
                    volume=0.85,
                )
            )

        if sc.sfx_id and sc.sfx_id in sfx_by_id:
            s_asset = sfx_by_id[sc.sfx_id]
            if s_asset.category == "transition":
                sfx_items.append(
                    SfxItem(
                        path=s_asset.file_path,
                        anchor=Anchor(seg=anchor_seg.id, offset=0.0, edge="start"),
                        category="transition",
                        duration=0.30,
                        volume=0.35,
                    )
                )
            elif not meme_has_audio:
                sfx_items.append(
                    SfxItem(
                        path=s_asset.file_path,
                        anchor=Anchor(seg=anchor_seg.id, offset=0.0, edge="end"),
                        category="reaction",
                        volume=0.85,
                    )
                )

    segments = sanitizer.enforce_voice_alternation(segments, cat)

    total_words = sum(len(s.read_text.split()) for s in segments)
    est_duration = round(max(15.0, total_words / 3.0 + len(segments) * 0.4), 1)

    music_items: list[MusicItem] = []
    chosen_bgm = bgm_by_id.get(plan.bgm_id) if plan.bgm_id else None
    if chosen_bgm is None:
        mood_matches = [b for b in cat.bgm if b.mood == plan.bgm_mood]
        chosen_bgm = random.choice(mood_matches) if mood_matches else (cat.bgm[0] if cat.bgm else None)
    if chosen_bgm:
        music_items.append(MusicItem(path=chosen_bgm.file_path, start=0.0, end=None, volume=0.28))

    bg = _pick_random_background(est_duration)
    narrator_voice = (
        cfg.default_voice.strip()
        or (voice_by_role.get("narrator").voice_id if voice_by_role.get("narrator") else "")
        or tts.get_default_voice()
    )

    project = Project(
        id=new_id() + new_id(),
        name=plan.title.strip(),
        post_codes=[post_code] if post_data else [],
        segments=segments,
        memes=memes,
        sfx=sfx_items,
        music=music_items,
        background=bg,
        voice=narrator_voice,
        gap=0.30,
        theme=cfg.default_theme,
        auto_ducking=cfg.auto_ducking,
        lock_meme_duration=True,
        wait_for_memes=True,
        hide_card_during_meme=False,
        mute_meme_audio_during_tts=True,
        caption=sanitizer.sanitize_display_text(plan.caption),
        hashtags=_normalize_hashtags(plan.hashtags),
    )

    warnings = _collect_warnings(segments, total_words, target_duration=req.target_duration)
    if pass_meta.get("pass2_fallback"):
        warnings.append({
            "type": "pass2_fallback",
            "seg_id": None,
            "message": "Bước 2 (chuốt kịch bản) gặp lỗi/timeout — đã tự động giữ kết quả bước 1.",
        })
    return {
        "plan": plan.model_dump(),
        "project": project.model_dump(),
        "stats": {
            "word_count": total_words,
            "estimated_duration": est_duration,
            "scene_count": len(segments),
            "bgm_mood": plan.bgm_mood,
            "vision_images_sent": vision_images_sent,
            "target_duration": req.target_duration,
            "story_style": req.story_style,
            "two_pass_used": pass_meta["two_pass_used"],
            "pass2_fallback": pass_meta["pass2_fallback"],
        },
        "warnings": warnings,
    }


def _collect_warnings(
    segments: list[Segment],
    total_words: int,
    *,
    target_duration: TargetDuration = DEFAULT_TARGET_DURATION,
) -> list[dict]:
    warnings: list[dict] = []
    spec = get_duration_spec(target_duration)
    if total_words < spec.min_words or total_words > spec.max_words:
        warnings.append({
            "type": "word_count",
            "seg_id": None,
            "message": f"Tổng số từ hiện tại là {total_words} (khuyến nghị {spec.word_range} từ / {spec.sec_range}).",
        })
    for idx, seg in enumerate(segments, start=1):
        style: Literal["post", "comment"] = "post" if seg.kind == "post" else "comment"
        lines = sanitizer.count_card_lines(seg.display_text, style)
        if lines > 5:
            warnings.append({
                "type": "wall_of_text",
                "seg_id": seg.id,
                "lines": lines,
                "message": f"Thẻ #{idx} đang có {lines} dòng (nên ≤ 5 dòng).",
            })
        diff = sanitizer.display_vs_tts_diff(seg.display_text, seg.read_text)
        if diff > sanitizer.TEXT_MISMATCH_THRESHOLD:
            warnings.append({
                "type": "text_mismatch",
                "seg_id": seg.id,
                "diff": diff,
                "message": f"Thẻ #{idx}: TTS lệch chữ {int(diff * 100)}% so với màn hình.",
            })
    return warnings
