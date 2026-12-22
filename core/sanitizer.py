"""Hardcoded Guardrails cho tiền xử lý kịch bản và render video."""

from __future__ import annotations

import difflib
import re
from typing import TYPE_CHECKING, Literal

from . import cards, tts

MAX_SCENE_TTS_SEC = 7.0
TEXT_MISMATCH_THRESHOLD = 0.18

if TYPE_CHECKING:
    from .catalog import AssetCatalog
    from .spec import Segment

_URL_RE = re.compile(r"https?://\S+|www\.\S+", re.IGNORECASE)
_MD_HEADING_RE = re.compile(r"(?m)^[ \t]*#{1,6}[ \t]+")
_MD_BOLD_ITALIC_RE = re.compile(r"(\*\*|__|~~|`)(.*?)\1", re.DOTALL)
_MD_LEFTOVER_RE = re.compile(r"\*\*|__|~~|`")
_INLINE_SPACE_RE = re.compile(r"[ \t]{2,}")
_MULTI_NEWLINE_RE = re.compile(r"\n{3,}")


def sanitize_display_text(text: str) -> str:
    """Xóa URL rác, ký tự Markdown thừa (** __ # ` ~~) và chuẩn hóa khoảng trắng."""
    if not text:
        return ""
    s = _URL_RE.sub("", text)
    s = _MD_HEADING_RE.sub("", s)
    for _ in range(2):
        s = _MD_BOLD_ITALIC_RE.sub(r"\2", s)
    s = _MD_LEFTOVER_RE.sub("", s)
    s = re.sub(r"(?m)^[ \t]*#[ \t]*$", "", s)
    lines = [_INLINE_SPACE_RE.sub(" ", line).strip() for line in s.splitlines()]
    s = "\n".join(lines)
    s = _MULTI_NEWLINE_RE.sub("\n\n", s)
    return s.strip()


def count_card_lines(text: str, style: Literal["post", "comment"] = "post") -> int:
    """Đếm số dòng thực tế khi render lên thẻ."""
    clean = sanitize_display_text(text)
    if not clean:
        return 0
    width = cards.POST_TEXT_W if style == "post" else cards.COMMENT_TEXT_W
    return len(cards.wrap(clean, cards.font(cards.TEXT_SIZE), width))


def _split_text_at_midpoint(text: str) -> tuple[str, str]:
    """Tách văn bản làm 2 phần gần điểm giữa nhất theo dấu câu hoặc khoảng trắng."""
    clean = text.strip()
    if len(clean) < 12:
        return clean, ""
    mid = len(clean) // 2
    best_idx = -1
    best_dist = len(clean)

    low = max(1, int(len(clean) * 0.25))
    high = min(len(clean) - 1, int(len(clean) * 0.75))
    for m in re.finditer(r"[.!?\u2026,;:\n]+\s*", clean):
        idx = m.end()
        if low <= idx <= high:
            dist = abs(idx - mid)
            if dist < best_dist:
                best_dist = dist
                best_idx = idx

    if best_idx == -1:
        for m in re.finditer(r"\s+", clean):
            idx = m.end()
            if low <= idx <= high:
                dist = abs(idx - mid)
                if dist < best_dist:
                    best_dist = dist
                    best_idx = idx

    if best_idx == -1:
        best_idx = mid

    return clean[:best_idx].strip(), clean[best_idx:].strip()


def split_long_segment(seg: Segment, max_lines: int = 5) -> list[Segment]:
    """Chống bức tường chữ: nếu vượt quá max_lines dòng thì chia thành nhiều thẻ liên tiếp."""
    from .spec import new_id

    clean_disp = sanitize_display_text(seg.display_text)
    style: Literal["post", "comment"] = "post" if seg.kind == "post" else "comment"
    width = cards.POST_TEXT_W if style == "post" else cards.COMMENT_TEXT_W
    pages = cards.paginate(clean_disp, max_lines=max_lines, width=width) if clean_disp else [""]
    if len(pages) <= 1:
        return [seg.model_copy(update={"display_text": clean_disp})]

    read_src = seg.read_text.strip()
    out: list[Segment] = []
    total_chars = max(1, sum(len(p) for p in pages))
    cursor = 0
    for i, page in enumerate(pages):
        is_first = i == 0
        is_last = i == len(pages) - 1
        if not read_src:
            sub_read = ""
        elif is_last:
            sub_read = read_src[cursor:].strip()
        else:
            approx = cursor + int(len(read_src) * (len(page) / total_chars))
            split_at = read_src.find(" ", max(cursor, approx - 15))
            if split_at == -1 or split_at >= len(read_src) - 5:
                sub_read = tts.normalize_for_speech(page)
            else:
                sub_read = read_src[cursor:split_at].strip()
                cursor = split_at + 1
        update_data: dict = {
            "display_text": page,
            "read_text": sub_read or tts.normalize_for_speech(page),
            "image_path": seg.image_path if is_first else None,
            "likes": seg.likes if is_last else None,
            "replies": seg.replies if is_last else None,
            "reposts": seg.reposts if is_last else None,
            "page_label": f"{i + 1}/{len(pages)}",
        }
        if not is_first:
            update_data["id"] = new_id()
        out.append(seg.model_copy(update=update_data))
    return out


def display_vs_tts_diff(display_text: str, tts_text: str) -> float:
    """Tính tỷ lệ lệch từ giữa display_text (đã chuẩn hóa) và tts_text (0.0 = khớp hoàn toàn)."""
    norm_disp = tts.normalize_for_speech(sanitize_display_text(display_text)).lower()
    norm_tts = tts.normalize_for_speech(tts_text).lower()
    w_disp = re.findall(r"\w+", norm_disp, flags=re.UNICODE)
    w_tts = re.findall(r"\w+", norm_tts, flags=re.UNICODE)
    if not w_disp and not w_tts:
        return 0.0
    if not w_disp or not w_tts:
        return 1.0
    ratio = difflib.SequenceMatcher(None, w_disp, w_tts).ratio()
    return round(max(0.0, 1.0 - ratio), 3)


def split_segment_by_duration(
    seg: Segment, audio_duration: float, speed: float = 1.1, max_sec: float = MAX_SCENE_TTS_SEC
) -> list[Segment]:
    """Chống chết nhịp: nếu thời lượng đọc > max_sec giây thì tách đôi thành 2 thẻ liên tiếp."""
    effective = audio_duration / max(0.5, speed)
    if effective <= max_sec:
        return [seg]

    from .spec import new_id

    clean_disp = sanitize_display_text(seg.display_text)
    d1, d2 = _split_text_at_midpoint(clean_disp)
    r1, r2 = _split_text_at_midpoint(seg.read_text.strip() or tts.normalize_for_speech(clean_disp))
    if not d2:
        return [seg]

    first = seg.model_copy(
        update={
            "display_text": d1,
            "read_text": r1 or tts.normalize_for_speech(d1),
            "likes": None,
            "replies": None,
            "reposts": None,
            "page_label": "1/2",
        }
    )
    second = seg.model_copy(
        update={
            "id": new_id(),
            "display_text": d2,
            "read_text": r2 or tts.normalize_for_speech(d2),
            "image_path": None,
            "page_label": "2/2",
        }
    )
    return [first, second]


def clamp_meme_duration(
    duration: float | None,
    source_duration: float,
    *,
    min_sec: float = 2.0,
    max_sec: float = 4.0,
    default_sec: float = 3.0,
) -> float:
    """Khóa thời lượng meme trong khoảng [min_sec, max_sec] giây (không vượt quá độ dài file gốc)."""
    target = default_sec if duration is None else float(duration)
    clamped = max(min_sec, min(target, max_sec))
    if source_duration and source_duration > 0:
        return round(min(source_duration, clamped), 2)
    return round(clamped, 2)


def enforce_voice_alternation(segments: list[Segment], catalog: AssetCatalog) -> list[Segment]:
    """Đảm bảo giọng đọc luân phiên Nam/Nữ giữa thẻ chính và các phản hồi liên tiếp."""
    if not segments:
        return segments

    voices = catalog.voices
    narrator_id = voices["narrator"].voice_id if "narrator" in voices else None
    male_pool = [
        voices[k].voice_id
        for k in ("comment_male_1", "comment_male_2")
        if k in voices and voices[k].voice_id
    ]
    female_pool = [
        voices[k].voice_id
        for k in ("comment_female_1", "comment_female_2")
        if k in voices and voices[k].voice_id
    ]

    def _voice_gender(voice_id: str | None) -> str | None:
        if not voice_id:
            return None
        for v in voices.values():
            if v.voice_id == voice_id:
                return v.gender
        return None

    out: list[Segment] = []
    prev_gender: str | None = None
    m_idx = 0
    f_idx = 0

    for seg in segments:
        if seg.kind == "post":
            vid = seg.voice or narrator_id
            prev_gender = _voice_gender(vid) or "male"
            out.append(seg.model_copy(update={"voice": vid}))
            continue

        want_gender = "female" if prev_gender != "female" else "male"
        cur_gender = _voice_gender(seg.voice)
        if seg.voice and cur_gender == want_gender:
            vid = seg.voice
            chosen_gender = cur_gender
        elif want_gender == "female" and female_pool:
            vid = female_pool[f_idx % len(female_pool)]
            f_idx += 1
            chosen_gender = "female"
        elif male_pool:
            vid = male_pool[m_idx % len(male_pool)]
            m_idx += 1
            chosen_gender = "male"
        elif female_pool:
            vid = female_pool[f_idx % len(female_pool)]
            f_idx += 1
            chosen_gender = "female"
        else:
            vid = seg.voice or narrator_id
            chosen_gender = want_gender

        prev_gender = chosen_gender
        out.append(seg.model_copy(update={"voice": vid}))

    return out
