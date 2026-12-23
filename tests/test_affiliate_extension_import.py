"""Tests for Chrome Extension MV3 import endpoint, review media downloader, Vault & RenderSpec."""

from __future__ import annotations

import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image

from core.jobs import JobManager
from pipelines.affiliate.fusion_director import AffiliateSceneDraft, AffiliateScriptDraft, save_draft
from pipelines.affiliate.ingest import ExtensionImportPayload, load_product_source
from pipelines.affiliate.media_vault import (
    NoApprovedBrollError,
    build_clips,
    download_selected_review_media,
    load_manifest,
)
from pipelines.affiliate.paths import get_product_paths
from pipelines.affiliate.review import build_render_spec
from pipelines.affiliate.router import create_router


def _make_jpeg_bytes(size=(64, 64), color=(80, 160, 220)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format="JPEG")
    return buf.getvalue()


class _FakeStreamResponse:
    def __init__(self, data: bytes, content_type: str):
        self._data = data
        self.headers = {"content-type": content_type}

    def raise_for_status(self):
        return None

    def iter_bytes(self, chunk_size=65536):
        yield self._data

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


class _FakeHttpxClient:
    def __init__(self, data: bytes, content_type: str):
        self._data = data
        self._content_type = content_type

    def stream(self, method: str, url: str):
        return _FakeStreamResponse(self._data, self._content_type)

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


class AffiliateExtensionImportTests(unittest.TestCase):
    def _build_test_app(self, tmp_dir: Path) -> tuple[TestClient, JobManager]:
        app = FastAPI()
        jm = JobManager(db_path=tmp_dir / "jobs.db")
        app.include_router(create_router(jobs=jm, base_dir=tmp_dir))
        return TestClient(app), jm

    def test_import_from_extension_creates_updates_and_dedupes(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            base = Path(tmp)
            client, jm = self._build_test_app(base)
            try:
                payload = {
                    "product_url": "https://shop.tiktok.com/view/product/172999888777",
                    "product_name": "Quạt mini cầm tay pin 4000mAh",
                    "confirmed_price_today": "149.000₫",
                    "shop_facts": ["Pin 4000mAh", "Nặng 180g"],
                    "reviews": [
                        {
                            "review_id": "r1",
                            "author_name": "Minh Anh",
                            "author_handle": "minhanh99",
                            "rating": 5,
                            "text": "Quạt mát cực kỳ, liên hệ 0912345678 nhé",
                            "media": [
                                {"type": "image", "url": "https://cdn.example.com/img1.jpg"},
                                {
                                    "type": "video",
                                    "url": "https://cdn.example.com/vid1.mp4",
                                    "poster_url": "https://cdn.example.com/p1.jpg",
                                },
                            ],
                        }
                    ],
                }
                r1 = client.post("/api/affiliate/import-from-extension", json=payload)
                self.assertEqual(r1.status_code, 200, r1.text)
                self.assertEqual(r1.headers.get("access-control-allow-origin"), "*")
                d1 = r1.json()
                self.assertTrue(d1["created"])
                self.assertEqual(d1["review_count"], 1)
                self.assertEqual(d1["media_count"], 2)
                pid = d1["product_id"]

                # Re-import same URL with duplicate review + 1 new review -> auto-matches existing product & dedupes
                payload2 = {
                    "product_url": "https://shop.tiktok.com/view/product/172999888777?source=share",
                    "product_name": "Quạt mini cầm tay pin 4000mAh",
                    "confirmed_price_today": "139.000₫",
                    "shop_facts": ["Pin 4000mAh", "3 cấp gió"],
                    "reviews": [
                        payload["reviews"][0],
                        {
                            "review_id": "r2",
                            "author_name": "Hoàng",
                            "rating": 4,
                            "text": "Mức 3 hơi ồn nhưng đáng tiền",
                            "media": [
                                {"type": "video", "url": "https://cdn.example.com/stream.m3u8"},
                            ],
                        },
                    ],
                }
                r2 = client.post("/api/affiliate/import-from-extension", json=payload2)
                self.assertEqual(r2.status_code, 200, r2.text)
                d2 = r2.json()
                self.assertFalse(d2["created"])
                self.assertEqual(d2["product_id"], pid)
                self.assertEqual(d2["confirmed_price_today"], "139.000₫")
                self.assertEqual(d2["review_count"], 2)
                self.assertEqual(d2["media_count"], 3)

                src = load_product_source(pid, base_dir=base)
                self.assertIsNotNone(src)
                self.assertEqual(src.source_url, "https://shop.tiktok.com/view/product/172999888777?source=share")
                # PII scrubbed from shop_reviews sent to AI, but author_name kept in review_media for permission contact
                self.assertFalse(any("0912345678" in t for t in src.shop_reviews))
                self.assertEqual(src.review_media[0].author_name, "Minh Anh")
                self.assertEqual(src.review_media[0].author_handle, "@minhanh99")
            finally:
                jm.close()

    def test_backward_compatible_legacy_product_source(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            paths = get_product_paths("sp_old", base_dir=base)
            paths.ensure_dirs()
            paths.source_json.write_text(
                json.dumps(
                    {
                        "schema_version": "1.0",
                        "product_id": "sp_old",
                        "product_name": "SP cũ",
                        "confirmed_price_today": "99k",
                        "threads_notes": ["note"],
                        "shop_facts": ["fact"],
                        "shop_reviews": ["rev"],
                    }
                ),
                encoding="utf-8",
            )
            src = load_product_source("sp_old", base_dir=base)
            self.assertIsNotNone(src)
            self.assertEqual(src.source_url, "")
            self.assertEqual(src.review_media, [])

    def test_download_review_media_image_mp4_hls_and_build_render_spec(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            base = Path(tmp)
            client, jm = self._build_test_app(base)
            try:
                resp = client.post(
                    "/api/affiliate/import-from-extension",
                    json={
                        "product_id": "sp_ext_dl",
                        "product_url": "https://shop.tiktok.com/view/product/999000111",
                        "product_name": "Máy xay mini",
                        "confirmed_price_today": "179k",
                        "reviews": [
                            {
                                "review_id": "r1",
                                "author_name": "Lan",
                                "author_handle": "@lan_shop",
                                "rating": 5,
                                "text": "Xay sinh tố rất mịn",
                                "media": [
                                    {"type": "image", "url": "https://cdn.example.com/a.jpg"},
                                    {"type": "video", "url": "https://cdn.example.com/b.mp4"},
                                    {"type": "video", "url": "https://cdn.example.com/c.m3u8"},
                                ],
                            }
                        ],
                    },
                )
                self.assertEqual(resp.status_code, 200)
                src = load_product_source("sp_ext_dl", base_dir=base)
                img_id = next(m.id for m in src.review_media if m.source_url.endswith("a.jpg"))
                mp4_id = next(m.id for m in src.review_media if m.source_url.endswith("b.mp4"))
                hls_id = next(m.id for m in src.review_media if m.source_url.endswith("c.m3u8"))

                jpg_bytes = _make_jpeg_bytes()
                fake_mp4 = b"\x00\x00\x00\x18ftypmp42" + (b"0" * 2048)

                def _client_factory(*args, **kwargs):
                    # Choose payload based on mocked URL via side_effect wrapper below
                    return _FakeHttpxClient(jpg_bytes, "image/jpeg")

                # 1) Image
                with mock.patch(
                    "pipelines.affiliate.media_vault.review_media_downloader.httpx.Client",
                    side_effect=_client_factory,
                ):
                    r_img = download_selected_review_media(
                        "sp_ext_dl", [img_id], select_as_broll=False, base_dir=base
                    )
                self.assertEqual(len(r_img["downloaded"]), 1)
                self.assertEqual(len(r_img["failed"]), 0)

                # 2) Direct MP4 + auto-promote to approved_broll/
                with mock.patch(
                    "pipelines.affiliate.media_vault.review_media_downloader.httpx.Client",
                    return_value=_FakeHttpxClient(fake_mp4, "video/mp4"),
                ), mock.patch(
                    "pipelines.affiliate.media_vault.review_media_downloader.media.probe",
                    return_value={"duration": 5.5, "width": 720, "height": 1280},
                ), mock.patch(
                    "pipelines.affiliate.media_vault.review_media_downloader.media.extract_frame",
                    side_effect=lambda s, t, d: Path(d).write_bytes(b"jpg"),
                ):
                    r_mp4 = download_selected_review_media(
                        "sp_ext_dl", [mp4_id], select_as_broll=True, permission_noted=True, base_dir=base
                    )
                self.assertEqual(len(r_mp4["downloaded"]), 1)

                # 3) HLS .m3u8 via FFmpeg + auto-promote to approved_broll/
                def _fake_ffmpeg(cmd, **kwargs):
                    Path(cmd[-1]).write_bytes(b"\x00\x00\x00\x18ftypisom" + (b"2" * 2048))
                    return mock.MagicMock(returncode=0, stderr="")

                with mock.patch(
                    "pipelines.affiliate.media_vault.review_media_downloader.subprocess.run",
                    side_effect=_fake_ffmpeg,
                ) as ff_mock, mock.patch(
                    "pipelines.affiliate.media_vault.review_media_downloader.media.probe",
                    return_value={"duration": 7.0, "width": 1080, "height": 1920},
                ), mock.patch(
                    "pipelines.affiliate.media_vault.review_media_downloader.media.extract_frame",
                    side_effect=lambda s, t, d: Path(d).write_bytes(b"jpg"),
                ):
                    r_hls = download_selected_review_media(
                        "sp_ext_dl", [hls_id], select_as_broll=True, base_dir=base
                    )
                self.assertTrue(ff_mock.called)
                self.assertEqual(len(r_hls["downloaded"]), 1)

                # Verify review_media statuses updated + Vault populated (auto-sliced into 2.5-4.0s B-roll clips)
                src_after = load_product_source("sp_ext_dl", base_dir=base)
                self.assertTrue(all(m.status == "downloaded" for m in src_after.review_media))
                clips = build_clips("sp_ext_dl", base_dir=base)
                self.assertEqual(len(clips), 3)
                self.assertTrue(all(2.5 <= (c.end - c.start) <= 4.0 for c in clips))

                # Verify PATCH review-media toggles selected_as_broll synced with Vault
                pr = client.patch(
                    f"/api/affiliate/products/sp_ext_dl/review-media/{mp4_id}",
                    json={"selected_as_broll": False},
                )
                self.assertEqual(pr.status_code, 200)
                self.assertEqual(len(build_clips("sp_ext_dl", base_dir=base)), 2)

                # Build RenderSpec using remaining selected video + attached review image
                img_rel = next(m.local_path for m in src_after.review_media if m.id == img_id)
                save_draft(
                    AffiliateScriptDraft(
                        product_id="sp_ext_dl",
                        product_name="Máy xay mini",
                        confirmed_price_today="179k",
                        title="Review máy xay",
                        scenes=[
                            AffiliateSceneDraft(
                                id="s1",
                                beat="hook",
                                label="Review thật",
                                display_text="Đừng mua máy xay mini nếu chưa xem clip này.",
                                tts_text="Đừng mua máy xay mini nếu chưa xem clip này.",
                                image_rel_path=img_rel,
                            )
                        ],
                    ),
                    base_dir=base,
                )
                spec = build_render_spec("sp_ext_dl", base_dir=base)
                self.assertEqual(spec.background.type, "clip_sequence")
                self.assertEqual(len(spec.background.clips), 2)
                self.assertIsNotNone(spec.segments[0].image_path)
                self.assertFalse(spec.anti_dup.allow_hflip)
            finally:
                jm.close()

    def test_affiliate_no_minecraft_fallback_and_ken_burns_image_slideshow(self):
        from core import cards

        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            base = Path(tmp)
            paths = get_product_paths("sp_visual_first", base_dir=base)
            paths.ensure_dirs()

            save_draft(
                AffiliateScriptDraft(
                    product_id="sp_visual_first",
                    product_name="Áo thun phối ren nữ",
                    confirmed_price_today="105k",
                    title="Review áo thun phối ren",
                    cta_text="👇 Nhấn giỏ hàng góc trái — Nay còn 105k",
                    scenes=[
                        AffiliateSceneDraft(
                            id="s1",
                            beat="hook",
                            label="Cảnh báo trước khi mua mẫu áo phối ren siêu dài này",
                            display_text="Đừng mua áo phối ren nếu chưa xem chất vải thật.",
                            tts_text="Đừng mua áo phối ren nếu chưa xem chất vải thật.",
                        ),
                        AffiliateSceneDraft(
                            id="s2",
                            beat="cta",
                            label="Giá hôm nay: 105k",
                            display_text="Hôm nay còn một trăm lẻ năm nghìn, xem giỏ hàng nhé.",
                            tts_text="Hôm nay còn một trăm lẻ năm nghìn, xem giỏ hàng nhé.",
                        ),
                    ],
                ),
                base_dir=base,
            )

            # 1) Neither video nor image -> MUST raise (NEVER fall back to Minecraft!)
            with self.assertRaises(NoApprovedBrollError):
                build_render_spec("sp_visual_first", base_dir=base)

            # 2) Only a square product image -> auto builds ImageSlideshowBackground (Ken Burns 1.0->1.08)
            img_path = paths.review_images_dir / "prod1.jpg"
            img_path.write_bytes(_make_jpeg_bytes(size=(800, 800)))

            spec = build_render_spec("sp_visual_first", base_dir=base)
            self.assertEqual(spec.background.type, "image_slideshow")
            self.assertEqual(len(spec.background.slides), 2)
            for sl in spec.background.slides:
                self.assertEqual(sl.zoom_start, 1.0)
                self.assertEqual(sl.zoom_end, 1.08)
                self.assertTrue(sl.blur_bg)
                self.assertGreaterEqual(sl.fg_width_frac, 0.70)
                self.assertLessEqual(sl.fg_width_frac, 0.85)

            self.assertEqual(spec.card_layout_preset, "visual_subtitle")
            self.assertGreaterEqual(spec.speed, 1.05)
            self.assertLessEqual(spec.speed, 1.08)
            self.assertFalse(spec.anti_dup.allow_hflip)
            self.assertEqual(spec.memes, [])

            # 3) CTA banner ONLY anchored to final CTA scene, bottom-left, y_pct 0.76-0.82
            self.assertEqual(len(spec.overlays), 1)
            cta_ov = spec.overlays[0]
            self.assertEqual(cta_ov.position, "bottom-left")
            self.assertIsNotNone(cta_ov.anchor_seg)
            self.assertEqual(cta_ov.anchor_seg, spec.segments[-1].id)
            self.assertGreaterEqual(cta_ov.y_pct, 0.76)
            self.assertLessEqual(cta_ov.y_pct, 0.82)

            # 4) Verify Pillow helpers: 1080x1920 slide, non-overflow pill badge, <=2-line subtitle
            slide_img = cards.compose_product_slide(img_path, width=1080, height=1920, blur_bg=True, fg_width_frac=0.80)
            self.assertEqual(slide_img.size, (1080, 1920))

            badge_img = cards.render_pill_badge("Cảnh báo trước khi mua mẫu áo phối ren siêu dài này", max_w=860, max_chars=28)
            self.assertLessEqual(badge_img.width, 860)
            self.assertLessEqual(len(cards.truncate_label("Cảnh báo trước khi mua mẫu áo phối ren siêu dài này", 28)), 28)

            sub_img = cards.render_clean_subtitle("Đừng mua áo phối ren nếu chưa xem chất vải thật.", max_w=960, max_lines=2)
            self.assertLessEqual(sub_img.width, 960)
            self.assertLessEqual(sub_img.height, 220)

    def test_fusion_director_disables_memes_and_normalizes_price_tts(self):
        from pipelines.affiliate.fusion_director import AffiliateAiPlan, generate_fusion_draft
        from pipelines.affiliate.ingest import ManualIngestRequest, ingest_manual

        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            base = Path(tmp)
            ingest_manual(
                "sp_no_meme",
                ManualIngestRequest(
                    product_name="Áo thun phối ren",
                    confirmed_price_today="105k",
                    threads_raw_text="Áo rẻ mà sợ vải mỏng lắm luôn",
                    shop_raw_text="Chất cotton co giãn",
                    reviews_raw_text="Phối ren xinh, giặt máy hơi nhăn nhẹ",
                ),
                base_dir=base,
            )

            fake_plan = AffiliateAiPlan(
                title="Review áo thun phối ren",
                cta_text="👇 Nhấn giỏ hàng góc trái — Nay còn 105k",
                scenes=[
                    AffiliateSceneDraft(
                        id="s1",
                        beat="hook",
                        label="Cảnh báo trước khi mua áo này ngay hôm nay",
                        display_text="Sợ áo phối ren mỏng? Mình test thật rồi.",
                        tts_text="Sợ áo phối ren mỏng? Giá nay 105k thôi.",
                        meme_id="some_meme",
                    ),
                    AffiliateSceneDraft(
                        id="s2",
                        beat="con",
                        label="Điểm trừ cần biết",
                        display_text="Giặt máy hơi nhăn nhẹ, nên phơi phẳng.",
                        tts_text="Giặt máy hơi nhăn nhẹ, nên phơi phẳng.",
                        meme_id="another_meme",
                    ),
                    AffiliateSceneDraft(
                        id="s3",
                        beat="cta",
                        label="Giá hôm nay: 105k",
                        display_text="Chốt ngay ở giỏ hàng góc trái nhé.",
                        tts_text="Chốt ngay ở giỏ hàng góc trái giá 105k.",
                    ),
                ],
            )
            res = generate_fusion_draft("sp_no_meme", base_dir=base, runner_fn=lambda _p: fake_plan)
            scenes = res["draft"]["scenes"]
            self.assertTrue(all(sc["meme_id"] is None for sc in scenes))
            self.assertTrue(all(len(sc["label"]) <= 28 for sc in scenes))
            self.assertIn("105 nghìn", scenes[0]["tts_text"])
            self.assertIn("105 nghìn", scenes[2]["tts_text"])

    def test_constant_bgm_defaults_and_draft_audio_overrides(self):
        from core.config import AppConfig
        from core.spec import RenderSpec
        from pipelines.affiliate.fusion_director import load_draft

        # 1) Global defaults: auto_ducking is OFF so BGM plays evenly without voice pumping
        self.assertFalse(AppConfig().auto_ducking)
        dummy_spec = RenderSpec(
            schema_version="1.0",
            project_id="p_dummy",
            title="t",
            segments=[],
            background={"type": "random_loop", "path": "x.mp4", "start": 0.0},
        )
        self.assertFalse(dummy_spec.auto_ducking)

        # 2) Backward-compatible loading of legacy draft JSON without bgm_volume/auto_ducking/speed
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            base = Path(tmp)
            paths = get_product_paths("sp_audio_cfg", base_dir=base)
            paths.ensure_dirs()
            (paths.review_images_dir / "p1.jpg").write_bytes(_make_jpeg_bytes())

            legacy_json = {
                "schema_version": "1.0",
                "product_id": "sp_audio_cfg",
                "product_name": "Tai nghe Bluetooth",
                "confirmed_price_today": "199k",
                "title": "Review tai nghe",
                "bgm_mood": "chill",
                "bgm_path": "bgm_test.mp3",
                "cta_text": "👇 Giỏ hàng góc trái — 199k",
                "scenes": [
                    {
                        "id": "s1",
                        "beat": "cta",
                        "label": "Giá 199k",
                        "display_text": "Âm bass ổn áp trong tầm giá.",
                        "tts_text": "Âm bass ổn áp trong tầm giá.",
                    }
                ],
            }
            paths.script_draft_json.write_text(json.dumps(legacy_json, ensure_ascii=False), encoding="utf-8")
            loaded = load_draft("sp_audio_cfg", base_dir=base)
            self.assertIsNotNone(loaded)
            self.assertFalse(loaded.auto_ducking)
            self.assertAlmostEqual(loaded.bgm_volume, 0.16)
            self.assertAlmostEqual(loaded.speed, 1.06)

            # Custom overrides propagate directly into RenderSpec
            loaded.bgm_volume = 0.24
            loaded.speed = 1.12
            loaded.auto_ducking = False
            save_draft(loaded, base_dir=base)

            with mock.patch("pipelines.affiliate.review.build_spec.media.safe_material", return_value=Path("bgm_test.mp3")):
                spec = build_render_spec("sp_audio_cfg", base_dir=base)
            self.assertFalse(spec.auto_ducking)
            self.assertAlmostEqual(spec.speed, 1.12)
            self.assertEqual(len(spec.music), 1)
            self.assertAlmostEqual(spec.music[0].volume, 0.24)

    def test_mini_editor_fields_map_to_render_spec_and_cards(self):
        from core import cards
        from pipelines.affiliate.fusion_director import (
            AffiliateExtraText,
            AffiliateSubtitleStyle,
        )

        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            base = Path(tmp)
            paths = get_product_paths("sp_editor", base_dir=base)
            paths.ensure_dirs()
            (paths.review_images_dir / "img1.jpg").write_bytes(_make_jpeg_bytes(size=(900, 900)))

            draft = AffiliateScriptDraft(
                product_id="sp_editor",
                product_name="Máy sấy tóc ion âm",
                confirmed_price_today="249k",
                title="Review máy sấy tóc",
                sfx_volume=0.55,
                gap=0.40,
                watermark_override="@myshop",
                cta_text="Chốt ngay 249k",
                cta_bg_color="#EF4444EE",
                cta_text_color="#FFFFFF",
                cta_position="bottom-center",
                cta_y_pct=0.79,
                subtitle_style=AffiliateSubtitleStyle(
                    font_size=48,
                    text_color="#FFE066",
                    bg_color="#111111",
                    bg_alpha=0.78,
                    y_pct=0.70,
                    show_badge=True,
                    badge_bg_color="#EF4444CC",
                    badge_text_color="#FFFFFF",
                    badge_y_pct=0.13,
                ),
                extra_texts=[
                    AffiliateExtraText(
                        id="tx1",
                        scene_id="s1",
                        text="Test thật 1 tuần",
                        position="top-center",
                        y_pct=0.22,
                    )
                ],
                scenes=[
                    AffiliateSceneDraft(
                        id="s1",
                        beat="hook",
                        label="Test thực tế",
                        display_text="Sấy nhanh khô, không xơ tóc.",
                        tts_text="Sấy nhanh khô, không xơ tóc.",
                        voice_override="custom_voice_a",
                        zoom_end=1.14,
                        blur_bg=False,
                        fg_width_frac=0.90,
                    ),
                    AffiliateSceneDraft(
                        id="s2",
                        beat="cta",
                        label="Giá 249k",
                        display_text="Xem ngay giỏ hàng góc trái.",
                        tts_text="Xem ngay giỏ hàng góc trái.",
                    ),
                ],
            )
            save_draft(draft, base_dir=base)
            spec = build_render_spec("sp_editor", base_dir=base)

            # Verify subtitle_style, watermark, gap, CTA styling, extra text overlay, voice_override & Ken Burns
            self.assertIsNotNone(spec.subtitle_style)
            self.assertEqual(spec.subtitle_style.font_size, 48)
            self.assertEqual(spec.subtitle_style.text_color, "#FFE066")
            self.assertAlmostEqual(spec.subtitle_style.bg_alpha, 0.78)
            self.assertAlmostEqual(spec.subtitle_style.badge_y_pct, 0.13)
            self.assertEqual(spec.watermark, "@myshop")
            self.assertAlmostEqual(spec.gap, 0.40)
            self.assertEqual(spec.segments[0].voice, "custom_voice_a")

            sl0 = spec.background.slides[0]
            self.assertAlmostEqual(sl0.zoom_end, 1.14)
            self.assertFalse(sl0.blur_bg)
            self.assertAlmostEqual(sl0.fg_width_frac, 0.90)

            self.assertEqual(len(spec.overlays), 2)
            cta_ov = spec.overlays[0]
            self.assertEqual(cta_ov.bg_color, "#EF4444EE")
            self.assertEqual(cta_ov.position, "bottom-center")
            self.assertAlmostEqual(cta_ov.y_pct, 0.79)
            self.assertEqual(cta_ov.anchor_seg, spec.segments[-1].id)
            extra_ov = spec.overlays[1]
            self.assertEqual(extra_ov.text, "Test thật 1 tuần")
            self.assertEqual(extra_ov.anchor_seg, spec.segments[0].id)

            # Verify Pillow helpers render cleanly with custom style & 90% fg width
            sub = cards.render_clean_subtitle(
                "Sấy nhanh khô, không xơ tóc.",
                font_size=48,
                text_color="#FFE066",
                bg_color="#111111",
                bg_alpha=200,
            )
            self.assertGreater(sub.width, 100)
            slide = cards.compose_product_slide(paths.review_images_dir / "img1.jpg", blur_bg=False, fg_width_frac=0.90)
            self.assertEqual(slide.size, (1080, 1920))


if __name__ == "__main__":
    unittest.main()
