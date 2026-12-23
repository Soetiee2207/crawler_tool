"""Neutral RenderSpec v1.0 contract and shared timeline models."""

from __future__ import annotations

import uuid
from pathlib import Path
from typing import Annotated, Literal, Union

from pydantic import BaseModel, Field, field_validator

from . import tts

Position = Literal[
    "top-left", "top-center", "top-right",
    "middle-left", "middle-center", "middle-right",
    "bottom-left", "bottom-center", "bottom-right",
]
CardLayoutPreset = Literal["center", "top_compact", "bottom_compact", "visual_subtitle"]


def new_id() -> str:
    return uuid.uuid4().hex[:8]


def rebase_data_path(raw_path: str | None, data_dir: Path | None) -> str | None:
    """Resolve relocated asset/media paths against the active data_dir."""
    if not raw_path or data_dir is None:
        return raw_path
    data_dir = data_dir.resolve()
    p = Path(raw_path)
    try:
        p.resolve().relative_to(data_dir)
        return str(p)
    except ValueError:
        pass
    norm = raw_path.replace("\\", "/")
    for marker in ("/data/videos/", "/data/media/"):
        idx = norm.lower().rfind(marker)
        if idx != -1:
            rel = norm[idx + len("/data/"):]
            return str(data_dir / Path(rel))
    for marker in ("/videos/", "/media/"):
        idx = norm.lower().rfind(marker)
        if idx != -1:
            rel = norm[idx + 1:]
            return str(data_dir / Path(rel))
    return raw_path


class Segment(BaseModel):
    id: str = Field(default_factory=new_id)
    post_code: str = ""
    kind: Literal["post", "reply"] = "post"
    code: str = ""
    username: str
    avatar_path: str | None = None
    verified: bool = False
    reply_to: str | None = None
    display_text: str
    read_text: str = ""
    published_at: str | None = None
    likes: int | None = None
    replies: int | None = None
    reposts: int | None = None
    image_path: str | None = None
    page_label: str | None = None
    badge: str | None = None
    hold: float = Field(0.0, ge=0, le=60)
    silent: float | None = Field(None, ge=0.1, le=60)
    scale: float = Field(1.0, ge=0.2, le=5)
    dx: float = Field(0.0, ge=-3000, le=3000)
    dy: float = Field(0.0, ge=-3000, le=3000)
    crop: tuple[float, float, float, float] = (0.0, 0.0, 0.0, 0.0)
    voice: str | None = None

    @field_validator("crop")
    @classmethod
    def _crop(cls, v: tuple[float, float, float, float]) -> tuple[float, float, float, float]:
        l, t, r, b = (min(max(x, 0.0), 0.95) for x in v)
        if l + r > 0.95 or t + b > 0.95:
            raise ValueError("crop chừa lại quá ít")
        return l, t, r, b


class Anchor(BaseModel):
    seg: str | None = None
    offset: float = 0.0
    edge: Literal["start", "end"] = "start"


class MemeItem(BaseModel):
    id: str = Field(default_factory=new_id)
    path: str
    anchor: Anchor = Anchor()
    trigger: Literal["after_tts", "end", "start"] | None = None
    duration: float | None = Field(None, gt=0)
    position: Position = "bottom-center"
    size: float = Field(0.62, ge=0.1, le=1.0)
    volume: float = Field(0.30, ge=0, le=2)
    chroma: bool | None = None


class SfxItem(BaseModel):
    id: str = Field(default_factory=new_id)
    path: str
    anchor: Anchor = Anchor()
    category: Literal["transition", "reaction"] = "reaction"
    duration: float | None = Field(None, gt=0)
    volume: float = Field(0.30, ge=0, le=2)


class TextItem(BaseModel):
    id: str = Field(default_factory=new_id)
    text: str
    anchor: Anchor = Anchor()
    duration: float | None = Field(None, gt=0)
    position: Literal["top", "middle", "bottom"] = "top"


class MusicItem(BaseModel):
    id: str = Field(default_factory=new_id)
    path: str
    start: float = Field(0.0, ge=0)
    end: float | None = None
    volume: float = Field(0.4, ge=0, le=1)


class RandomLoopBackground(BaseModel):
    type: Literal["random_loop"] = "random_loop"
    path: str
    start: float = Field(0.0, ge=-1)


Background = RandomLoopBackground


class ClipItem(BaseModel):
    path: str
    start: float = Field(0.0, ge=0)
    end: float | None = Field(None, gt=0)
    mute_audio: bool = True


class ClipSequenceBackground(BaseModel):
    type: Literal["clip_sequence"] = "clip_sequence"
    clips: list[ClipItem] = Field(min_length=1)


class ImageSlideItem(BaseModel):
    path: str
    duration: float = Field(3.2, ge=0.5, le=30.0)
    zoom_start: float = Field(1.0, ge=1.0, le=1.25)
    zoom_end: float = Field(1.08, ge=1.0, le=1.35)
    blur_bg: bool = True
    fg_width_frac: float = Field(0.80, ge=0.50, le=1.0)


class ImageSlideshowBackground(BaseModel):
    type: Literal["image_slideshow"] = "image_slideshow"
    slides: list[ImageSlideItem] = Field(min_length=1)


BackgroundSpec = Annotated[
    Union[RandomLoopBackground, ClipSequenceBackground, ImageSlideshowBackground],
    Field(discriminator="type"),
]


class OverlayItem(BaseModel):
    id: str = Field(default_factory=new_id)
    type: Literal["badge", "cta_banner", "price_tag", "image", "text"] = "cta_banner"
    position: Position = "bottom-center"
    start: float = Field(0.0, ge=0)
    end: float | None = Field(None, gt=0)
    anchor_seg: str | None = None
    y_pct: float | None = Field(None, ge=0.0, le=0.95)
    text: str = ""
    asset_path: str | None = None
    bg_color: str = "#111111E6"
    text_color: str = "#FFFFFF"


class AntiDupConfig(BaseModel):
    enabled: bool = True
    zoom_min: float = Field(1.01, ge=1.0, le=1.10)
    zoom_max: float = Field(1.03, ge=1.0, le=1.10)
    brightness_delta: float = Field(0.025, ge=0.0, le=0.10)
    contrast_delta: float = Field(0.03, ge=0.0, le=0.10)
    saturation_delta: float = Field(0.03, ge=0.0, le=0.10)
    allow_hflip: bool = False
    seed: int | None = None


class SubtitleStyle(BaseModel):
    font_size: int = Field(44, ge=30, le=56)
    text_color: str = "#FFFFFF"
    bg_color: str = "#0A0A0C"
    bg_alpha: float = Field(0.65, ge=0.0, le=0.95)
    y_pct: float = Field(0.68, ge=0.45, le=0.82)
    show_badge: bool = True
    badge_bg_color: str = "#111111CC"
    badge_text_color: str = "#FFFFFF"
    badge_y_pct: float = Field(0.11, ge=0.06, le=0.25)


class RenderSpec(BaseModel):
    """Neutral schema v1.0 shared across vertical video pipelines."""

    schema_version: Literal["1.0"] = "1.0"
    project_id: str | None = None
    title: str = ""
    segments: list[Segment]
    texts: list[TextItem] = []
    memes: list[MemeItem] = []
    sfx: list[SfxItem] = []
    music: list[MusicItem] = []
    background: BackgroundSpec
    card_layout_preset: CardLayoutPreset = "center"
    subtitle_style: SubtitleStyle | None = None
    overlays: list[OverlayItem] = []
    voice: str = Field(default_factory=lambda: tts.get_default_voice())
    precision: Literal["fp32", "int8"] = "fp32"
    speed: float = Field(1.1, ge=0.7, le=1.8)
    gap: float = Field(0.30, ge=0, le=5)
    silent: float = Field(2.5, ge=0.1, le=60)
    theme: Literal["light", "dark"] = "light"
    auto_ducking: bool = False
    lock_meme_duration: bool = True
    wait_for_memes: bool = True
    hide_card_during_meme: bool = False
    mute_meme_audio_during_tts: bool = True
    watermark: str | None = None
    anti_dup: AntiDupConfig | None = None
