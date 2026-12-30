"""Layout geometry, audio exclusivity plan, and timeline calculator."""

from __future__ import annotations

from pathlib import Path
from typing import Literal

from PIL import Image

from . import cards, catalog as cat_mod, media, sanitizer
from .spec import (
    Anchor,
    CardLayoutPreset,
    MemeItem,
    OverlayItem,
    RenderSpec,
    Segment,
    SfxItem,
    rebase_data_path,
)

W, H = 1080, 1920
FPS = 30
TEXT_TOP = 120
CARD_TOP = 220
CARD_BOTTOM_MAX = 1080
CARD_SAFE_BOTTOM = 1536  # 80% of H: keeps bottom 20% caption zone clear
CARD_MAX_H = CARD_SAFE_BOTTOM - CARD_TOP
MEME_ZONE_TOP = 1095
MEME_ZONE_BOTTOM = 1595
MEME_MIN_W = 520  # ~48% of 1080
MEME_MAX_W = 920  # ~85% of 1080
MEME_MIN_H = 300
MEME_MAX_H = 480
WATERMARK_Y = 1615
SAFE_BOTTOM = 300
LEAD_IN = 0.35
TAIL = 0.6
AFTER_TTS_PAD = 0.08
SCENE_TAIL_PAD = 0.15
SILENT_SEGMENT = 2.5


def card_image(
    seg: Segment,
    theme: str,
    scaled: bool = True,
    data_root: Path | None = None,
) -> Image.Image:
    clean_text = sanitizer.sanitize_display_text(seg.display_text)
    avatar = rebase_data_path(seg.avatar_path, data_root) if seg.avatar_path and not Path(seg.avatar_path).exists() else seg.avatar_path
    image = rebase_data_path(seg.image_path, data_root) if seg.image_path and not Path(seg.image_path).exists() else seg.image_path
    img = cards.render_card(
        seg.username, clean_text, style="post" if seg.kind == "post" else "comment",
        avatar_path=avatar, verified=seg.verified, published_at=seg.published_at,
        likes=seg.likes, replies=seg.replies, reposts=seg.reposts, image_path=image,
        page_label=seg.page_label, badge=seg.badge, theme=theme,
    )
    if scaled and abs(seg.scale - 1) > 1e-3:
        img = img.resize((round(img.width * seg.scale), round(img.height * seg.scale)), Image.LANCZOS)
    if img.height > CARD_MAX_H:
        ratio = CARD_MAX_H / img.height
        img = img.resize((max(2, round(img.width * ratio)), CARD_MAX_H), Image.LANCZOS)
    return img


def card_xy(card: Image.Image, seg: Segment, preset: CardLayoutPreset = "center") -> tuple[int, int]:
    max_bottom = min(CARD_SAFE_BOTTOM, WATERMARK_Y - 16)
    if preset == "top_compact":
        y = round(CARD_TOP + seg.dy)
    elif preset == "bottom_compact":
        y = round(max(CARD_TOP, max_bottom - card.height) + seg.dy)
    else:
        band = CARD_BOTTOM_MAX - CARD_TOP
        y = round(CARD_TOP + (band - card.height) / 2 + seg.dy)
    if seg.dy == 0:
        if y + card.height > max_bottom:
            y = max_bottom - card.height
        if y < CARD_TOP:
            y = CARD_TOP
    return round((W - card.width) / 2 + seg.dx), y


def placed_card(
    seg: Segment,
    theme: str,
    preset: CardLayoutPreset = "center",
    data_root: Path | None = None,
    subtitle_style=None,
) -> tuple[Image.Image, tuple[int, int]]:
    if preset == "visual_subtitle":
        clean_text = sanitizer.sanitize_display_text(seg.display_text)
        if subtitle_style is not None:
            img = cards.render_clean_subtitle(
                clean_text,
                font_size=subtitle_style.font_size,
                text_color=subtitle_style.text_color,
                bg_color=subtitle_style.bg_color,
                bg_alpha=int(round(subtitle_style.bg_alpha * 255)),
            )
            center_y = int(round(H * subtitle_style.y_pct))
            y = max(int(H * 0.45), min(int(H * 0.84) - img.height, center_y - img.height // 2))
        else:
            img = cards.render_clean_subtitle(clean_text)
            # Safe lower subtitle zone: y ≈ 64–74% (above bottom 22% platform description/cart bar)
            zone_top = int(round(H * 0.64))
            zone_bottom = int(round(H * 0.74))
            y = max(zone_top, min(zone_bottom - img.height, (zone_top + zone_bottom - img.height) // 2))
        x = (W - img.width) // 2
        return img, (x, y)
    img = card_image(seg, theme, data_root=data_root)
    x, y = card_xy(img, seg, preset=preset)
    l, t, r, b = seg.crop
    if any(seg.crop):
        box = (round(img.width * l), round(img.height * t), round(img.width * (1 - r)), round(img.height * (1 - b)))
        img = img.crop(box)
        x, y = x + box[0], y + box[1]
    return img, (x, y)


def text_xy(img: Image.Image, position: str) -> tuple[int, int]:
    y = {"top": TEXT_TOP, "middle": (H - img.height) // 2, "bottom": H - SAFE_BOTTOM - img.height}[position]
    return (W - img.width) // 2, y


def overlay_xy(img: Image.Image, ov: OverlayItem) -> tuple[int, int]:
    row, col = ov.position.split("-")
    x = {"left": 48, "center": (W - img.width) // 2, "right": W - img.width - 48}[col]
    if ov.y_pct is not None:
        y = max(24, min(H - img.height - 24, int(round(H * ov.y_pct))))
        return x, y
    if row == "top":
        y = 92
    elif row == "middle":
        y = (H - img.height) // 2
    else:
        y = WATERMARK_Y - img.height - 22
    return x, y


def meme_size(src: Path, frac: float, max_avail_h: int | None = None) -> tuple[int, int]:
    """Scale meme keeping aspect ratio with larger comfortable bounds while never exceeding max_avail_h."""
    info = media.probe(src)
    src_w = info["width"] or W
    src_h = info["height"] or W
    w = min(MEME_MAX_W, max(MEME_MIN_W, int(W * frac))) // 2 * 2
    h = int(w * src_h / src_w) // 2 * 2
    if h < MEME_MIN_H:
        cand_w = int(MEME_MIN_H * src_w / src_h) // 2 * 2
        if cand_w <= MEME_MAX_W:
            w, h = cand_w, MEME_MIN_H
        else:
            w = MEME_MAX_W // 2 * 2
            h = int(w * src_h / src_w) // 2 * 2
    cap_h = min(MEME_MAX_H, max_avail_h) if max_avail_h is not None else MEME_MAX_H
    if h > cap_h:
        h = max(2, cap_h // 2 * 2)
        w = max(2, int(h * src_w / src_h) // 2 * 2)
    return max(2, w), max(2, h)


def meme_xy(position: str, w: int, h: int, card_bottom: int | None = None) -> tuple[int, int]:
    row, col = position.split("-")
    x = {"left": 48, "center": (W - w) // 2, "right": W - w - 48}[col]
    if row == "bottom":
        zone_top = max(MEME_ZONE_TOP, (card_bottom + 16) if card_bottom is not None else MEME_ZONE_TOP)
        zone_bottom = WATERMARK_Y - 16
        zone_top = min(zone_top, zone_bottom - h)
        avail = max(0, zone_bottom - zone_top - h)
        y = max(CARD_TOP, min(zone_bottom - h, zone_top + avail // 2))
    elif row == "top":
        y = 110
    else:
        y = (CARD_TOP + CARD_BOTTOM_MAX - h) // 2
    return x, y


def boxes_overlap(a: tuple[int, int, int, int], b: tuple[int, int, int, int]) -> bool:
    return a[0] < b[2] and a[2] > b[0] and a[1] < b[3] and a[3] > b[1]


def resolve_meme_trigger(m: MemeItem) -> Literal["after_tts", "end", "start"]:
    if m.trigger is not None:
        return m.trigger
    return "after_tts" if m.anchor.edge == "end" else "start"


def resolve_scene_audio_plan(spec: RenderSpec) -> dict:
    """Enforce mutually exclusive audio ownership after speech per scene."""
    try:
        cat = cat_mod.load_catalog()
        cat_meme_audio = {m.file_path: m.has_audio for m in cat.memes}
        cat_sfx_cat = {s.file_path: s.category for s in cat.sfx}
    except Exception:
        cat_meme_audio = {}
        cat_sfx_cat = {}

    def _meme_has_audio(m: MemeItem) -> bool:
        if m.volume <= 0:
            return False
        if m.path in cat_meme_audio:
            return cat_meme_audio[m.path]
        try:
            return bool(media.probe(media.safe_material(m.path, "memes")).get("has_audio", False))
        except Exception:
            return False

    def _sfx_cat(x: SfxItem) -> Literal["transition", "reaction"]:
        if x.category == "transition":
            return "transition"
        if x.duration is not None and x.duration <= 0.35:
            return "transition"
        return cat_sfx_cat.get(x.path, "reaction")

    owner_by_seg: dict[str, Literal["meme_audio", "reaction_sfx", "none"]] = {}
    allowed_meme_audio_ids: set[str] = set()
    allowed_sfx_ids: set[str] = set()
    sfx_cat_map: dict[str, Literal["transition", "reaction"]] = {}

    for seg in spec.segments:
        seg_memes = [m for m in spec.memes if m.anchor.seg == seg.id]
        seg_sfx = [x for x in spec.sfx if x.anchor.seg == seg.id]

        trans_sfx = [x for x in seg_sfx if _sfx_cat(x) == "transition"]
        react_sfx = [x for x in seg_sfx if _sfx_cat(x) == "reaction" and x.volume > 0]

        if trans_sfx:
            allowed_sfx_ids.add(trans_sfx[0].id)
            sfx_cat_map[trans_sfx[0].id] = "transition"

        meme_audio_cands = [m for m in seg_memes if _meme_has_audio(m)]
        if meme_audio_cands:
            owner_by_seg[seg.id] = "meme_audio"
            allowed_meme_audio_ids.add(meme_audio_cands[0].id)
        elif react_sfx:
            owner_by_seg[seg.id] = "reaction_sfx"
            allowed_sfx_ids.add(react_sfx[0].id)
            sfx_cat_map[react_sfx[0].id] = "reaction"
        else:
            owner_by_seg[seg.id] = "none"

    for m in spec.memes:
        if not m.anchor.seg and _meme_has_audio(m):
            allowed_meme_audio_ids.add(m.id)
    for x in spec.sfx:
        if not x.anchor.seg and x.volume > 0:
            allowed_sfx_ids.add(x.id)
            sfx_cat_map[x.id] = _sfx_cat(x)

    return {
        "owner_by_seg": owner_by_seg,
        "allowed_meme_audio_ids": allowed_meme_audio_ids,
        "allowed_sfx_ids": allowed_sfx_ids,
        "sfx_cat_map": sfx_cat_map,
    }


def meme_key(m: MemeItem, src: Path) -> str | None:
    if m.chroma is False:
        return None
    key = media.detect_key_color(src)
    return key or ("0x00ff00" if m.chroma else None)


class Timeline:
    """Absolute start/end of every segment and item, given real voice durations (1.0x)."""

    def __init__(self, spec: RenderSpec, voice_durations: dict[str, float]) -> None:
        self.audio_plan = resolve_scene_audio_plan(spec)
        meme_durs: dict[str, float] = {}
        for m in spec.memes:
            src = media.safe_material(m.path, "memes")
            full = media.probe(src)["duration"]
            meme_durs[m.id] = (
                sanitizer.clamp_meme_duration(m.duration, full)
                if spec.lock_meme_duration
                else min(m.duration or full, full)
            )
        sfx_durs: dict[str, float] = {}
        for x in spec.sfx:
            full = media.probe(media.safe_material(x.path, "sfx"))["duration"]
            if self.audio_plan["sfx_cat_map"].get(x.id) == "transition":
                sfx_durs[x.id] = min(full, x.duration or 0.30, 0.30)
            else:
                sfx_durs[x.id] = min(full, x.duration or full, 3.0)

        self.seg: dict[str, tuple[float, float]] = {}
        self.seg_read_end: dict[str, float] = {}
        self.seg_read_len: dict[str, float] = {}
        t = LEAD_IN
        for s in spec.segments:
            voice = voice_durations.get(s.id)
            read_len = voice / spec.speed if voice else (s.silent or spec.silent)
            read_end = t + read_len
            self.seg_read_len[s.id] = read_len
            self.seg_read_end[s.id] = read_end
            end = read_end + s.hold
            if spec.wait_for_memes:
                for m in spec.memes:
                    if m.anchor.seg != s.id:
                        continue
                    trig = resolve_meme_trigger(m)
                    if trig == "after_tts":
                        m_start = max(read_end + AFTER_TTS_PAD, read_end + AFTER_TTS_PAD + m.anchor.offset)
                        end = max(end, m_start + meme_durs[m.id] + SCENE_TAIL_PAD)
                    elif trig == "end":
                        m_start = max(0.0, t + 0.65 * read_len + m.anchor.offset)
                        end = max(end, m_start + meme_durs[m.id] + SCENE_TAIL_PAD)
                if self.audio_plan["owner_by_seg"].get(s.id) == "reaction_sfx":
                    for x in spec.sfx:
                        if (
                            x.anchor.seg == s.id
                            and x.id in self.audio_plan["allowed_sfx_ids"]
                            and self.audio_plan["sfx_cat_map"].get(x.id) == "reaction"
                        ):
                            s_start = max(read_end + AFTER_TTS_PAD, read_end + AFTER_TTS_PAD + x.anchor.offset)
                            end = max(end, s_start + sfx_durs[x.id] + SCENE_TAIL_PAD)
            self.seg[s.id] = (t, end)
            t = end + spec.gap

        self.segments_end = t - spec.gap if spec.segments else LEAD_IN
        self.last_tts_end = max(self.seg_read_end.values()) if self.seg_read_end else LEAD_IN
        self.total = round(self.segments_end + TAIL, 3)

        # Visual display spans: first scene shows immediately at t=0.0 (zero blank intro / thumbnail)
        # while TTS audio still starts at LEAD_IN for a clean onset.
        starts = [self.seg[s.id][0] for s in spec.segments]
        self.card_shows: dict[str, tuple[float, float]] = {}
        for idx, s in enumerate(spec.segments):
            vis_start = 0.0 if idx == 0 else starts[idx]
            vis_end = starts[idx + 1] if idx + 1 < len(starts) else self.total
            self.card_shows[s.id] = (vis_start, vis_end)

        self.memes: dict[str, tuple[float, float]] = {}
        for m in spec.memes:
            st = min(self.total, self.at_meme(m))
            seg_end = self.seg[m.anchor.seg][1] if m.anchor.seg in self.seg else self.total
            en = min(self.total, seg_end, st + meme_durs[m.id])
            self.memes[m.id] = (st, max(st, en))
        self.sfx: dict[str, tuple[float, float]] = {}
        for x in spec.sfx:
            if x.id not in self.audio_plan["allowed_sfx_ids"]:
                self.sfx[x.id] = (0.0, 0.0)
                continue
            seg_id = x.anchor.seg
            seg_end = self.seg[seg_id][1] if seg_id in self.seg else self.total
            if seg_id in self.seg and self.audio_plan["sfx_cat_map"].get(x.id) == "transition":
                st = self.seg[seg_id][0]
            elif seg_id in self.seg and x.anchor.edge == "end":
                st = max(self.seg_read_end[seg_id] + AFTER_TTS_PAD, self.seg_read_end[seg_id] + AFTER_TTS_PAD + x.anchor.offset)
            else:
                st = self.at(x.anchor)
            st = min(self.total, st)
            en = min(self.total, seg_end, st + sfx_durs[x.id])
            self.sfx[x.id] = (st, max(st, en))
        self.texts = {
            x.id: (
                min(self.total, self.at(x.anchor)),
                min(self.total, self.at(x.anchor) + x.duration) if x.duration else self.total,
            )
            for x in spec.texts
        }

    def at_meme(self, m: MemeItem) -> float:
        trig = resolve_meme_trigger(m)
        if m.anchor.seg in self.seg:
            if trig == "after_tts":
                base = self.seg_read_end[m.anchor.seg] + AFTER_TTS_PAD
                return max(self.seg_read_end[m.anchor.seg] + AFTER_TTS_PAD, base + m.anchor.offset)
            if trig == "end":
                base = self.seg[m.anchor.seg][0] + 0.65 * self.seg_read_len[m.anchor.seg]
            else:
                base = self.seg[m.anchor.seg][0]
        else:
            base = 0.0
        return max(0.0, base + m.anchor.offset)

    def at(self, anchor: Anchor) -> float:
        if anchor.seg in self.seg:
            base = self.seg_read_end[anchor.seg] if anchor.edge == "end" else self.seg[anchor.seg][0]
        else:
            base = 0.0
        return max(0.0, base + anchor.offset)
