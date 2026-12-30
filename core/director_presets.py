"""Shared duration presets, storytelling constants, and 2-pass orchestration helpers."""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Callable, Iterable, Literal, TypeVar

log = logging.getLogger(__name__)

TargetDuration = Literal["short", "standard", "deep"]
StoryStyle = Literal["auto", "drama_story", "sarcastic_roast", "debate_2_sides", "deep_insight"]

TPlan = TypeVar("TPlan")


@dataclass(frozen=True)
class DurationSpec:
    key: TargetDuration
    label: str
    min_words: int
    max_words: int
    sec_range: str
    scene_range: str

    @property
    def word_range(self) -> str:
        return f"{self.min_words}–{self.max_words}"


DURATION_SPECS: dict[TargetDuration, DurationSpec] = {
    "short": DurationSpec(
        key="short",
        label="Ngắn (~30s)",
        min_words=95,
        max_words=125,
        sec_range="28–35s",
        scene_range="4–5",
    ),
    "standard": DurationSpec(
        key="standard",
        label="Chuẩn cuốn (~45–50s)",
        min_words=140,
        max_words=185,
        sec_range="42–55s",
        scene_range="5–8",
    ),
    "deep": DurationSpec(
        key="deep",
        label="Sâu (~60s)",
        min_words=185,
        max_words=225,
        sec_range="55–68s",
        scene_range="7–10",
    ),
}

DEFAULT_TARGET_DURATION: TargetDuration = "standard"
DEFAULT_STORY_STYLE: StoryStyle = "auto"

STYLE_LABELS: dict[StoryStyle, str] = {
    "auto": "Tự động",
    "drama_story": "Drama / Hóng biến",
    "sarcastic_roast": "Cà khịa / Hài mặn",
    "debate_2_sides": "Tranh luận 2 phe",
    "deep_insight": "Góc khuất / Thực tế",
}

BANNED_AI_PHRASES: tuple[str, ...] = (
    "Trong cuộc sống hiện đại",
    "Có thể thấy rằng",
    "Không thể phủ nhận",
    "Hôm nay mình sẽ review",
    "Nhìn chung",
    "Tóm lại là",
    "Bạn đang tìm kiếm",
    "Hãy cùng mình tìm hiểu",
    "Không chỉ vậy",
    "Điều đáng chú ý là",
)


def get_duration_spec(target_duration: str | None) -> DurationSpec:
    if target_duration in DURATION_SPECS:
        return DURATION_SPECS[target_duration]  # type: ignore[index]
    return DURATION_SPECS[DEFAULT_TARGET_DURATION]


def normalize_story_style(story_style: str | None) -> StoryStyle:
    if story_style in STYLE_LABELS:
        return story_style  # type: ignore[return-value]
    return DEFAULT_STORY_STYLE


def format_banned_phrases() -> str:
    return ", ".join(f'"{p}"' for p in BANNED_AI_PHRASES)


def count_tts_words(scenes: Iterable[object]) -> int:
    total = 0
    for sc in scenes:
        if isinstance(sc, dict):
            txt = str(sc.get("tts_text") or sc.get("read_text") or "")
        else:
            txt = str(getattr(sc, "tts_text", None) or getattr(sc, "read_text", None) or "")
        total += len(txt.split())
    return total


def run_two_pass_structured(
    pass1_fn: Callable[[], TPlan],
    pass2_prompt_builder: Callable[[TPlan], str],
    pass2_fn: Callable[[str], TPlan],
    *,
    two_pass_polish: bool = True,
    label: str = "director",
) -> tuple[TPlan, dict]:
    """Run Pass 1 (Writer) and optionally Pass 2 (Critic & Polisher) with safe fallback."""
    draft_plan = pass1_fn()
    meta = {
        "two_pass_requested": bool(two_pass_polish),
        "two_pass_used": False,
        "pass2_fallback": False,
        "pass2_fallback_reason": "",
    }
    if not two_pass_polish:
        return draft_plan, meta

    try:
        critic_prompt = pass2_prompt_builder(draft_plan)
        polished_plan = pass2_fn(critic_prompt)
        meta["two_pass_used"] = True
        return polished_plan, meta
    except Exception as exc:
        log.warning(
            "[%s] Pass 2 (Critic & Polisher) lỗi (%s) — tự fallback an toàn về kết quả Pass 1",
            label,
            exc,
        )
        meta["pass2_fallback"] = True
        meta["pass2_fallback_reason"] = str(exc)
        return draft_plan, meta
