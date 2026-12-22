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

from core import ai_runner, catalog, config as app_config, image_sheet, media, sanitizer, tts
from core.spec import Anchor, Background, MemeItem, MusicItem, Segment, SfxItem, new_id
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
    scenes: list[AIScriptScene] = Field(min_length=1, max_length=12)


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
) -> str:
    extra = f"\nYêu cầu bổ sung của người dùng: {extra_instruction.strip()}\n" if extra_instruction.strip() else ""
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
            "rồi trả về 1 JSON hợp lệ đúng schema.\n\n"
        )
        vision_rule = (
            "   - **Ưu tiên bình luận có ảnh meme (`img_slot`):** Dựa vào nội dung nhìn thấy trong `media_sheet.jpg`, "
            "chỉ chọn bình luận có ảnh meme THỰC SỰ hài hước/đắt giá khớp mạch truyện và đặt `use_original_image: true`. "
            "Với bình luận chỉ có ảnh meme (text gốc rỗng/cụt), được viết 1 câu dẫn ngắn 4–8 từ bám sát nội dung ảnh (KHÔNG tự bịa từ vô nghĩa kiểu '4K'). "
            "Với scene comment ĐÃ CÓ ảnh meme (`has_image: true`), đặt `meme_id: null` (không chèn thêm green-screen meme đè lên).\n"
        )
    else:
        tool_instruction = (
            "NHIỆM VỤ: Chỉ đọc dữ liệu JSON bên dưới (TUYỆT ĐỐI KHÔNG gọi tool, KHÔNG đọc/sửa file trong workspace) "
            "và trả về 1 JSON hợp lệ đúng schema được yêu cầu.\n\n"
        )
        vision_rule = (
            "   - Nếu scene đã có ảnh thật (`has_image: true`) ở bài gốc hoặc bình luận, đặt `use_original_image: true` "
            "(với bình luận đã có ảnh meme thì đặt `meme_id: null` để tránh đè meme).\n"
        )

    return (
        "Bạn là Đạo diễn Kịch bản TikTok chuyên chuyển thể bài viết + bình luận Threads thành video ngắn giữ chân người xem cực cao.\n"
        f"{tool_instruction}"
        "QUY TẮC BẮT BUỘC:\n"
        "1. ĐỘ DÀI TỐI ƯU (RETENTION): Tổng số từ của toàn bộ `tts_text` trong các scenes PHẢI nằm trong khoảng **85–125 từ tiếng Việt (~25–40 giây)** "
        "để tối đa tỷ lệ xem hết video.\n"
        "2. HOOK 3 GIÂY ĐẦU (BẮT BUỘC CHO SCENE 1 — `source_type: \"post\"`):\n"
        "   - Câu đầu tiên của `post` PHẢI ngắn gọn (**tối đa 12–15 từ**), đi thẳng vào mâu thuẫn, tình huống tréo ngoe hoặc câu hỏi gây tò mò ngay lập tức.\n"
        "   - Cắt bỏ hoàn toàn lời chào/mào đầu dài dòng.\n"
        "   - Toàn bộ Scene 1 KHÔNG quá **35 từ** để vào comment đầu tiên thật nhanh.\n"
        "3. NHỊP DỰNG & LỌC COMMENT: Chỉ lấy bình luận của NGƯỜI XEM KHÁC (tuyệt đối KHÔNG lấy câu trả lời của chủ bài viết, "
        "KHÔNG lấy câu vô nghĩa kiểu 'mình gửi ảnh rồi nha', '4K', 'hóng', 'xin link', tag tên). "
        "Chọn **3–5 comment** đắt giá nhất, mỗi comment ngắn gọn sắc bén (ưu tiên **10–25 từ/comment**), "
        "sắp xếp theo mạch tăng dần độ bất ngờ/tranh luận; comment cuối phải là cú chốt mặn nhất hoặc quan điểm gây tranh cãi để kéo bình luận.\n"
        "4. TÁCH ĐÔI & ĐỒNG BỘ 1-1 VĂN BẢN MỖI SCENE:\n"
        "   - `display_text`: Văn bản sạch hiển thị trên thẻ Threads (tối đa 3–5 dòng, không Markdown ** __ #, không URL). "
        "Được phép sửa lỗi gõ sai dấu tiếng Việt rõ ràng theo ngữ cảnh (vd: `tụi`->`tui`, `khẩn`->`khấn`), giữ nguyên giọng văn tự nhiên.\n"
        "   - `tts_text`: PHẢI bám sát 100% nội dung và cấu trúc của `display_text`. CHỈ ĐƯỢC PHÉP phiên âm số, ký hiệu, viết tắt, teencode "
        "(vd: `ko`->`không`, `dc`->`được`, `500k`->`năm trăm ca`, `ngày 15`->`ngày mười lăm`, `%`->`phần trăm`, `:`->`,`). "
        "CẤM TUYỆT ĐỐI tự thêm từ cảm thán (như `á má`, `trời ơi`, `tôi...`) hoặc viết lại câu làm sai khác với `display_text`.\n"
        "5. ĐẠO DIỄN ÂM THANH & HÌNH ẢNH:\n"
        "   - Chọn `bgm_mood` (`funny_upbeat`, `drama_tension`, `chill`, `sad`) và `bgm_id` khớp trong `assets_catalog.bgm`.\n"
        "   - Bài gốc (`source_type: \"post\"`) dùng `voice_role: \"narrator\"`; nếu `post.has_image` là true thì đặt `use_original_image: true`.\n"
        f"{vision_rule}"
        "   - Các comment (`source_type: \"comment\"`) luân phiên `voice_role` Nam/Nữ (`comment_female_1`, `comment_male_1`, `comment_female_2`, `comment_male_2`).\n"
        "   - Chọn `meme_id` từ `assets_catalog.memes`: CHỈ dùng **1–2 meme ngắn** ở đúng điểm nhấn để tạo pattern interrupt (KHÔNG lạm dụng gây loãng, "
        "CHỈ cho scene không có ảnh meme bình luận), `meme_duration` từ **1.2 đến 2.2** giây, "
        "và đặt `meme_trigger` là `\"after_tts\"` (bắt buộc chạy sau khi đọc hết câu, không bật giữa thoại).\n"
        "   - Chọn `sfx_id` từ `assets_catalog.sfx`: nếu scene đã có `meme_id` mà meme đó có `has_audio: true` thì KHÔNG chọn SFX loại `reaction` "
        "(chỉ được chọn tối đa SFX loại `transition` siêu ngắn đầu cảnh, hoặc để null).\n"
        "   - `source_code` và `username` phải khớp với dữ liệu đầu vào.\n"
        "6. CAPTION & HASHTAGS:\n"
        "   - `caption`: 1–2 dòng ngắn gọn, tự nhiên, kết bằng 1 câu hỏi mở khơi gợi phe phái/ý kiến người xem để kéo bình luận.\n"
        "   - `hashtags`: 3–5 hashtag tiếng Việt (không dấu hoặc có dấu) đúng ngách nội dung video, KHÔNG dùng hashtag rác như `#fyp`, `#xuhuong`, `#viral`.\n"
        f"{extra}\n"
        f"DỮ LIỆU ĐẦU VÀO:\n{payload_json}"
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
                )
                try:
                    plan = run_agy_director(vision_prompt, cfg, attach_files=[sheet_path])
                    vision_images_sent = len(labeled_images)
                except Exception as e:
                    log.warning("AI Director vision lỗi (%s), tự chuyển sang text-only", e)
                    text_prompt = _build_prompt(
                        post_payload,
                        comments_payload,
                        compact_cat,
                        req.extra_instruction,
                        has_sheet=False,
                    )
                    plan = run_agy_director(text_prompt, cfg)
            else:
                text_prompt = _build_prompt(
                    post_payload, comments_payload, compact_cat, req.extra_instruction, has_sheet=False
                )
                plan = run_agy_director(text_prompt, cfg)
    else:
        prompt = _build_prompt(
            post_payload,
            comments_payload,
            compact_cat,
            req.extra_instruction,
            has_sheet=False,
        )
        plan = run_agy_director(prompt, cfg)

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

    warnings = _collect_warnings(segments, total_words)
    return {
        "plan": plan.model_dump(),
        "project": project.model_dump(),
        "stats": {
            "word_count": total_words,
            "estimated_duration": est_duration,
            "scene_count": len(segments),
            "bgm_mood": plan.bgm_mood,
            "vision_images_sent": vision_images_sent,
        },
        "warnings": warnings,
    }


def _collect_warnings(segments: list[Segment], total_words: int) -> list[dict]:
    warnings: list[dict] = []
    if total_words < 85 or total_words > 125:
        warnings.append({
            "type": "word_count",
            "seg_id": None,
            "message": f"Tổng số từ hiện tại là {total_words} (khuyến nghị 85–125 từ).",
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
