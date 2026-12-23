"""Build validated RenderSpec v1.0 from Affiliate draft + approved_broll and render via core."""

from __future__ import annotations

import shutil
import uuid
from datetime import datetime
from pathlib import Path
from typing import Callable

from core import cards, catalog, config as app_config, media, renderer, sanitizer, tts
from core.spec import (
    Anchor,
    AntiDupConfig,
    CardLayoutPreset,
    ClipSequenceBackground,
    ImageSlideItem,
    ImageSlideshowBackground,
    MemeItem,
    MusicItem,
    OverlayItem,
    RenderSpec,
    Segment,
    SfxItem,
    SubtitleStyle,
)
from core.validator import preflight_check
from ..fusion_director import AffiliateScriptDraft, load_draft
from ..media_vault import NoApprovedBrollError, build_clips, load_manifest
from ..paths import get_product_paths
from ..store import AffiliateStore


_IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp"}


def _collect_product_images(product_id: str, *, base_dir: Path | None = None) -> list[Path]:
    """Gather local product/review images from Vault manifest and media/review_images/."""
    paths = get_product_paths(product_id, base_dir=base_dir)
    media_root = paths.media_dir.resolve()
    found: list[Path] = []
    seen: set[Path] = set()

    manifest = load_manifest(paths.manifest_json, paths.product_id)
    for item in manifest.items:
        if item.media_type != "image" or item.status == "rejected":
            continue
        p = (media_root / item.file_rel_path).resolve()
        if p.is_relative_to(media_root) and p.is_file() and p not in seen:
            seen.add(p)
            found.append(p)

    if paths.review_images_dir.is_dir():
        for p in sorted(paths.review_images_dir.iterdir()):
            rp = p.resolve()
            if rp.is_file() and rp.suffix.lower() in _IMAGE_EXTS and rp not in seen:
                seen.add(rp)
                found.append(rp)
    return found


class PriceNotConfirmedError(ValueError):
    """Raised when user has not confirmed today's price before rendering."""


def build_render_spec(
    product_id: str,
    *,
    draft: AffiliateScriptDraft | None = None,
    card_layout_preset: CardLayoutPreset = "visual_subtitle",
    speed: float | None = None,
    voice: str | None = None,
    base_dir: Path | None = None,
) -> RenderSpec:
    """Assemble Visual-First Affiliate RenderSpec v1.0.

    Background priority (NEVER falls back to Minecraft/gameplay folders):
      1) Approved B-roll videos from Vault (`clip_sequence`, paced 2.5–4.0s).
      2) Product/review images (`image_slideshow`, 9:16 blur backdrop + Ken Burns 1.0->1.08).
    """
    active_draft = draft or load_draft(product_id, base_dir=base_dir)
    if not active_draft:
        raise ValueError(f"Chưa có kịch bản nháp cho sản phẩm '{product_id}'")
    if not active_draft.confirmed_price_today.strip():
        raise PriceNotConfirmedError("Bắt buộc xác nhận 'Giá hôm nay' trước khi render video Affiliate.")

    eff_speed = float(speed if speed is not None else active_draft.speed)
    cfg = app_config.load_config()
    paths = get_product_paths(product_id, base_dir=base_dir)
    media_root = paths.media_dir.resolve()
    anti_dup_cfg = AntiDupConfig(enabled=cfg.anti_dup_enabled, allow_hflip=False)

    # Priority 1: approved video B-roll from Vault
    try:
        clips = build_clips(product_id, base_dir=base_dir)
        background_spec = ClipSequenceBackground(type="clip_sequence", clips=clips)
    except NoApprovedBrollError:
        # Priority 2: product/review images with Ken Burns 9:16
        avail_images = _collect_product_images(product_id, base_dir=base_dir)
        if not avail_images:
            raise NoApprovedBrollError(
                "Chưa có video B-roll hoặc ảnh sản phẩm/review nào. "
                "Hãy tải ít nhất 1 video hoặc ảnh ở Bước 2 (Kho B-roll) trước khi render."
            )
        slides: list[ImageSlideItem] = []
        for idx, sc in enumerate(active_draft.scenes):
            chosen_img: Path | None = None
            if sc.image_rel_path:
                cand = (media_root / sc.image_rel_path).resolve()
                if cand.is_relative_to(media_root) and cand.is_file():
                    chosen_img = cand
            if chosen_img is None:
                chosen_img = avail_images[idx % len(avail_images)]
            words = max(4, len((sc.tts_text or sc.display_text).split()))
            est_dur = round(max(2.6, min(6.5, words / (3.0 * max(0.9, eff_speed)) + 0.6)), 2)
            slides.append(
                ImageSlideItem(
                    path=str(chosen_img),
                    duration=est_dur,
                    zoom_start=1.0,
                    zoom_end=float(sc.zoom_end),
                    blur_bg=bool(sc.blur_bg),
                    fg_width_frac=float(sc.fg_width_frac),
                )
            )
        background_spec = ImageSlideshowBackground(type="image_slideshow", slides=slides)

    cat = catalog.load_catalog()
    voice_by_role = cat.voices
    default_voice = (
        (voice or "").strip()
        or cfg.default_voice.strip()
        or (voice_by_role.get("narrator").voice_id if voice_by_role.get("narrator") else "")
        or tts.get_default_voice()
    )

    meme_by_id = {m.id: m for m in cat.memes}
    sfx_by_id = {s.id: s for s in cat.sfx}

    segments: list[Segment] = []
    memes: list[MemeItem] = []
    sfx_items: list[SfxItem] = []
    scene_last_seg: dict[str, str] = {}
    is_visual_first = card_layout_preset == "visual_subtitle"

    for idx, sc in enumerate(active_draft.scenes):
        clean_disp = sanitizer.sanitize_display_text(sc.display_text)
        read_txt = sc.tts_text.strip() or tts.normalize_for_speech(clean_disp)
        role_cfg = voice_by_role.get(sc.voice_role)
        seg_voice = (
            (sc.voice_override or "").strip()
            or (voice or "").strip()
            or (role_cfg.voice_id if role_cfg and role_cfg.voice_id else default_voice)
        )

        resolved_image_path: str | None = None
        if sc.image_rel_path:
            cand_img = (media_root / sc.image_rel_path).resolve()
            if cand_img.is_relative_to(media_root) and cand_img.is_file():
                resolved_image_path = str(cand_img)

        raw_badge = sc.label or f"Giá hôm nay: {active_draft.confirmed_price_today}"
        compact_badge = cards.truncate_label(raw_badge, max_chars=28)

        seg = Segment(
            id=sc.id,
            post_code=active_draft.product_id,
            kind="post",
            code=f"aff_{idx + 1}",
            username=active_draft.product_name[:28],
            verified=False,
            display_text=clean_disp,
            read_text=read_txt,
            image_path=resolved_image_path,
            badge=compact_badge,
            voice=seg_voice,
        )
        split_segs = sanitizer.split_long_segment(seg, max_lines=2 if is_visual_first else 4)
        segments.extend(split_segs)
        anchor_seg = split_segs[-1]
        scene_last_seg[sc.id] = anchor_seg.id

        # Disable intrusive meme popups in Visual-First Affiliate mode
        meme_has_audio = False
        if not is_visual_first and sc.meme_id and sc.meme_id in meme_by_id:
            m_asset = meme_by_id[sc.meme_id]
            meme_has_audio = m_asset.has_audio
            try:
                m_src = media.safe_material(m_asset.file_path, "memes")
                m_full = media.probe(m_src)["duration"]
            except Exception:
                m_full = 3.5
            dur = sanitizer.clamp_meme_duration(m_asset.default_duration, m_full)
            trig = "start" if sc.meme_trigger == "start" else "after_tts"
            memes.append(
                MemeItem(
                    path=m_asset.file_path,
                    anchor=Anchor(seg=anchor_seg.id, offset=0.0, edge="start" if trig == "start" else "end"),
                    trigger=trig,
                    duration=dur,
                    position="bottom-center",
                    size=0.62,
                    volume=0.80,
                )
            )

        if sc.sfx_id and sc.sfx_id in sfx_by_id and float(active_draft.sfx_volume) > 0:
            s_asset = sfx_by_id[sc.sfx_id]
            if s_asset.category == "transition":
                sfx_items.append(
                    SfxItem(
                        path=s_asset.file_path,
                        anchor=Anchor(seg=split_segs[0].id, offset=0.0, edge="start"),
                        category="transition",
                        duration=0.28,
                        volume=float(active_draft.sfx_volume),
                    )
                )
            elif not is_visual_first and not meme_has_audio:
                sfx_items.append(
                    SfxItem(
                        path=s_asset.file_path,
                        anchor=Anchor(seg=anchor_seg.id, offset=0.0, edge="end"),
                        category="reaction",
                        volume=min(1.0, max(0.2, float(active_draft.sfx_volume))),
                    )
                )

    music_items: list[MusicItem] = []
    if active_draft.bgm_path and float(active_draft.bgm_volume) > 0:
        try:
            media.safe_material(active_draft.bgm_path, "music")
            music_items.append(
                MusicItem(
                    path=active_draft.bgm_path,
                    start=0.0,
                    end=None,
                    volume=float(active_draft.bgm_volume),
                )
            )
        except Exception:
            pass

    # CTA banner ONLY appears on the final CTA scene (bottom-left above TikTok cart button)
    cta_scene = next((sc for sc in reversed(active_draft.scenes) if sc.beat == "cta"), active_draft.scenes[-1])
    cta_anchor_seg = scene_last_seg.get(cta_scene.id, segments[-1].id)
    cta_text = (
        active_draft.cta_text.strip()
        or f"👇 Nhấn giỏ hàng góc trái — Nay còn {active_draft.confirmed_price_today}"
    )
    overlays = [
        OverlayItem(
            id="aff_price_badge",
            type="cta_banner",
            position=active_draft.cta_position,
            start=0.0,
            end=None,
            anchor_seg=cta_anchor_seg,
            y_pct=float(active_draft.cta_y_pct),
            text=cta_text,
            bg_color=active_draft.cta_bg_color,
            text_color=active_draft.cta_text_color,
        )
    ]
    for et in active_draft.extra_texts:
        txt = (et.text or "").strip()
        if not txt:
            continue
        anchor_id = scene_last_seg.get(et.scene_id)
        if not anchor_id:
            continue
        overlays.append(
            OverlayItem(
                id=f"aff_txt_{et.id}",
                type="badge",
                position=et.position,
                start=0.0,
                end=None,
                anchor_seg=anchor_id,
                y_pct=et.y_pct,
                text=txt,
                bg_color=et.bg_color,
                text_color=et.text_color,
            )
        )

    eff_subtitle_style = (
        SubtitleStyle(**active_draft.subtitle_style.model_dump())
        if active_draft.subtitle_style is not None
        else None
    )
    eff_watermark = (
        active_draft.watermark_override
        if active_draft.watermark_override is not None
        else cfg.watermark_text
    )

    return RenderSpec(
        schema_version="1.0",
        project_id=f"aff_{active_draft.product_id}",
        title=active_draft.title or active_draft.product_name,
        segments=segments,
        memes=memes,
        sfx=sfx_items,
        music=music_items,
        background=background_spec,
        card_layout_preset=card_layout_preset,
        subtitle_style=eff_subtitle_style,
        overlays=overlays,
        voice=default_voice,
        precision="fp32",
        speed=eff_speed,
        gap=float(active_draft.gap),
        theme=cfg.default_theme,
        auto_ducking=bool(active_draft.auto_ducking),
        lock_meme_duration=True,
        wait_for_memes=True,
        hide_card_during_meme=False,
        mute_meme_audio_during_tts=True,
        watermark=eff_watermark,
        anti_dup=anti_dup_cfg,
    )


def preflight_affiliate(
    product_id: str,
    *,
    draft: AffiliateScriptDraft | None = None,
    card_layout_preset: CardLayoutPreset = "visual_subtitle",
    voice: str | None = None,
    base_dir: Path | None = None,
) -> dict:
    spec = build_render_spec(
        product_id,
        draft=draft,
        card_layout_preset=card_layout_preset,
        voice=voice,
        base_dir=base_dir,
    )
    return preflight_check(spec)


def preview_affiliate(
    product_id: str,
    *,
    draft: AffiliateScriptDraft | None = None,
    card_layout_preset: CardLayoutPreset = "visual_subtitle",
    voice: str | None = None,
    base_dir: Path | None = None,
) -> tuple[Path, float]:
    spec = build_render_spec(
        product_id,
        draft=draft,
        card_layout_preset=card_layout_preset,
        voice=voice,
        base_dir=base_dir,
    )
    out = renderer.PREVIEW_DIR / f"aff_{product_id}.mp4"
    return renderer.render_preview(spec, out_path=out)


def render_affiliate(
    product_id: str,
    *,
    draft: AffiliateScriptDraft | None = None,
    card_layout_preset: CardLayoutPreset = "visual_subtitle",
    voice: str | None = None,
    store: AffiliateStore | None = None,
    base_dir: Path | None = None,
    on_progress: Callable[[float, str], None] = lambda f, m: None,
) -> dict:
    spec = build_render_spec(
        product_id,
        draft=draft,
        card_layout_preset=card_layout_preset,
        voice=voice,
        base_dir=base_dir,
    )
    paths = get_product_paths(product_id, base_dir=base_dir)
    paths.ensure_dirs()

    work = renderer.WORK_DIR / ("aff_" + uuid.uuid4().hex[:8])
    work.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    dest = paths.outputs_dir / f"{product_id}_{stamp}.mp4"
    tmp_out = work / "out.mp4"
    try:
        tl, _, _ = renderer.render_spec(spec, work, tmp_out, preview=False, on_progress=on_progress)
        shutil.move(str(tmp_out), str(dest))
        vid_id = None
        if store is not None:
            vid_id = store.add_video(product_id, spec.title, dest, round(tl.total, 2), spec.model_dump())
        on_progress(1.0, "Xong")
        return {"id": vid_id, "product_id": product_id, "path": str(dest), "duration": round(tl.total, 2)}
    finally:
        shutil.rmtree(work, ignore_errors=True)


__all__ = [
    "NoApprovedBrollError",
    "PriceNotConfirmedError",
    "build_render_spec",
    "preflight_affiliate",
    "preview_affiliate",
    "render_affiliate",
]
