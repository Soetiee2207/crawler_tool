"""End-to-end regression smoke test protecting the Threads video pipeline."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from core import cards, catalog, media, renderer
from core.spec import Anchor, Background, MemeItem, MusicItem, RenderSpec, Segment, SfxItem
from core.timeline import AFTER_TTS_PAD, MEME_MIN_W, TAIL, WATERMARK_Y, meme_size
from core.validator import preflight_check
from pipelines.threads.spec_adapter import Project, project_to_spec
from threads_crawler import cli, web


class ThreadsRegressionSmokeTests(unittest.TestCase):
    def test_project_to_spec_preserves_threads_defaults(self):
        proj = Project(
            id="reg_01",
            name="Smoke test",
            segments=[Segment(id="s1", kind="post", username="tester", display_text="Xin chào", read_text="Xin chào")],
            background=Background(path="dummy.mp4", start=0.0),
        )
        spec = project_to_spec(proj)
        self.assertIsInstance(spec, RenderSpec)
        self.assertEqual(spec.schema_version, "1.0")
        self.assertEqual(spec.background.type, "random_loop")
        self.assertEqual(spec.card_layout_preset, "center")
        self.assertFalse(spec.auto_ducking)

        # Verify optional subtitle_style & overlays pass through project_to_spec cleanly
        from core.spec import OverlayItem, SubtitleStyle

        proj.card_layout_preset = "visual_subtitle"
        proj.subtitle_style = SubtitleStyle(font_size=46, text_color="#FFE066", bg_alpha=0.72, y_pct=0.69)
        proj.overlays = [
            OverlayItem(
                id="ov1",
                type="badge",
                position="bottom-left",
                anchor_seg=proj.segments[-1].id,
                y_pct=0.77,
                text="Follow kênh nhé",
            )
        ]
        spec2 = project_to_spec(proj)
        self.assertEqual(spec2.card_layout_preset, "visual_subtitle")
        self.assertIsNotNone(spec2.subtitle_style)
        self.assertEqual(spec2.subtitle_style.font_size, 46)
        self.assertEqual(len(spec2.overlays), 1)
        self.assertEqual(spec2.overlays[0].anchor_seg, proj.segments[-1].id)
        self.assertEqual(spec.overlays, [])
        self.assertEqual(spec.theme, "light")

    def test_enlarged_meme_size_and_zero_overlaps(self):
        mats = media.list_materials()
        if not mats["backgrounds"] or not mats["memes"] or not mats["sfx"] or not mats["music"]:
            self.skipTest("Missing assets")

        cat = catalog.load_catalog()
        audio_meme = next((m.file_path for m in cat.memes if m.has_audio), mats["memes"][0]["path"])
        trans_sfx = next((s.file_path for s in cat.sfx if s.category == "transition"), mats["sfx"][0]["path"])
        react_sfx = next((s.file_path for s in cat.sfx if s.category == "reaction"), mats["sfx"][0]["path"])

        src_meme = media.safe_material(audio_meme, "memes")
        mw, mh = meme_size(src_meme, 0.62)
        self.assertGreaterEqual(mw, MEME_MIN_W)
        self.assertGreaterEqual(max(mw, mh), 480)

        s1 = Segment(id="s1", kind="post", username="op_user", display_text="Chuyện công sở cực căng hôm nay", read_text="Chuyện công sở cực căng hôm nay")
        s2 = Segment(id="s2", kind="reply", username="cmt_1", display_text="Đúng quá luôn á bạn ơi", read_text="Đúng quá luôn á bạn ơi")
        proj = Project(
            id="smoke_reg",
            name="Smoke Threads",
            segments=[s1, s2],
            memes=[
                MemeItem(
                    id="m1",
                    path=audio_meme,
                    anchor=Anchor(seg="s1", edge="end"),
                    trigger="after_tts",
                    duration=2.2,
                    size=0.62,
                    volume=0.5,
                )
            ],
            sfx=[
                SfxItem(id="xt", path=trans_sfx, anchor=Anchor(seg="s1", edge="start"), category="transition", duration=0.25, volume=0.35),
                SfxItem(id="xr", path=react_sfx, anchor=Anchor(seg="s1", edge="end"), category="reaction", volume=0.8),
            ],
            music=[MusicItem(id="b1", path=mats["music"][0]["path"], volume=0.28)],
            background=Background(path=mats["backgrounds"][0]["path"], start=0.0),
            speed=1.0,
            watermark="@chillvideos666",
        )
        spec = project_to_spec(proj)
        rep = preflight_check(spec, voice_durations={"s1": 2.1, "s2": 1.8})
        self.assertEqual(rep["geometry"]["overlaps"], [])
        self.assertEqual(rep["scenes"][0]["audio_owner_after_tts"], "meme_audio")
        self.assertGreaterEqual(rep["scenes"][0]["meme_start"], rep["scenes"][0]["tts_end"] + AFTER_TTS_PAD - 0.02)
        self.assertLessEqual(rep["trailing_gap"], TAIL + 0.05)

        img = cards.render_card("op_user", "Light mode check")
        self.assertEqual(img.getpixel((img.width // 2, img.height - 45))[:3], (255, 255, 255))

    def test_threads_preview_mp4_probe_duration_and_streams(self):
        mats = media.list_materials()
        if not mats["backgrounds"] or not mats["memes"]:
            self.skipTest("Missing assets")
        proj = Project(
            id="smoke_prev_mp4",
            segments=[Segment(id="s1", kind="post", username="op", display_text="Ngắn gọn thôi", read_text="")],
            memes=[MemeItem(id="m1", path=mats["memes"][0]["path"], anchor=Anchor(seg="s1", edge="end"), trigger="after_tts", duration=2.0, size=0.62)],
            background=Background(path=mats["backgrounds"][0]["path"], start=0.0),
            silent=1.2,
            watermark="@chillvideos666",
        )
        with tempfile.TemporaryDirectory() as tmp:
            out_path = Path(tmp) / "smoke.mp4"
            rendered, total = renderer.render_preview(project_to_spec(proj), out_path=out_path)
            self.assertTrue(rendered.exists())
            info = media.probe(rendered)
            self.assertEqual((info["width"], info["height"]), (540, 960))
            self.assertTrue(info["has_audio"])
            self.assertLess(abs(info["duration"] - total), 0.25)

    def test_comment_images_preserved_in_script_and_director(self):
        from PIL import Image
        from pipelines.threads import director, script_builder

        with tempfile.TemporaryDirectory() as tmp:
            img_path = Path(tmp) / "cmt.jpg"
            Image.new("RGB", (400, 300), "red").save(img_path)

            fake_post = {
                "code": "P1",
                "username": "op",
                "user_verified": False,
                "text": "Bài gốc test",
                "like_count": 100,
                "reply_count": 1,
                "repost_count": 0,
                "media": [],
                "replies": [
                    {
                        "code": "C1",
                        "username": "cmt_photo",
                        "user_verified": False,
                        "text": "Ảnh hài nè",
                        "like_count": 50,
                        "reply_count": 0,
                        "repost_count": 0,
                        "reply_to_username": "op",
                        "media": [{"type": "image", "url": "http://x/cmt.jpg", "path": str(img_path)}],
                    }
                ],
            }

            segs = script_builder.build_script(fake_post, ["C1"], max_lines=5, with_image=True)
            self.assertEqual(segs[1].image_path, str(img_path))

            card_img = cards.render_card("cmt_photo", "Ảnh hài nè", style="comment", image_path=str(img_path))
            self.assertGreater(card_img.height, 450)

            plan = director.AIScriptPlan(
                title="Test comment image",
                bgm_mood="funny_upbeat",
                scenes=[
                    director.AIScriptScene(
                        source_type="post", source_code="P1", username="op",
                        display_text="Bài gốc", tts_text="Bài gốc", voice_role="narrator",
                    ),
                    director.AIScriptScene(
                        source_type="comment", source_code="C1", username="cmt_photo",
                        display_text="Ảnh hài nè", tts_text="Ảnh hài nè", voice_role="comment_female_1",
                        use_original_image=False,
                    ),
                ],
            )
            with patch("pipelines.threads.director.run_agy_director", return_value=plan):
                res = director.direct_script(director.DirectRequest(post_code="P1"), post_data=fake_post)
            self.assertEqual(res["project"]["segments"][1]["image_path"], str(img_path))

    def test_contact_sheet_generation_and_gif_support(self):
        from PIL import Image
        from core.image_sheet import build_contact_sheet

        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)
            items: list[tuple[str, Path]] = []
            # 1 POST image + 10 comment images (including animated GIF)
            post_img = tmp_dir / "post.jpg"
            Image.new("RGB", (800, 600), "navy").save(post_img)
            items.append(("POST", post_img))

            for i in range(1, 10):
                p = tmp_dir / f"m_{i}.jpg"
                Image.new("RGB", (500, 500), "teal").save(p)
                items.append((f"M{i}", p))

            gif_path = tmp_dir / "m_10.gif"
            frames = [Image.new("RGB", (320, 240), c) for c in ("red", "green")]
            frames[0].save(gif_path, save_all=True, append_images=frames[1:], duration=100, loop=0)
            items.append(("M10", gif_path))

            out_sheet = build_contact_sheet(items, tmp_dir / "media_sheet.jpg", tile_size=320, cols=4, quality=80)
            self.assertIsNotNone(out_sheet)
            self.assertTrue(out_sheet.is_file())
            self.assertLess(out_sheet.stat().st_size, 300_000)
            with Image.open(out_sheet) as sheet_img:
                self.assertEqual(sheet_img.size, (1280, 960))

    def test_director_caps_comment_images_at_10_and_skips_greenscreen_meme(self):
        from PIL import Image
        from pipelines.threads import director

        mats = media.list_materials()
        if not mats["memes"]:
            self.skipTest("Missing memes")
        cat = catalog.load_catalog()
        sample_meme_id = cat.memes[0].id

        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)
            replies = []
            # 15 image comments with varying like counts + 18 text-only comments
            for i in range(15):
                p = tmp_dir / f"c_{i}.jpg"
                Image.new("RGB", (300, 300), "orange").save(p)
                replies.append({
                    "code": f"CI_{i}",
                    "username": f"u_{i}",
                    "user_verified": False,
                    "text": "" if i % 3 == 0 else f"Meme hay vl số {i}",
                    "like_count": (i + 1) * 10,
                    "reply_count": 1,
                    "repost_count": 0,
                    "media": [{"type": "image", "url": f"http://x/{i}.jpg", "path": str(p)}],
                })
            for j in range(18):
                replies.append({
                    "code": f"CT_{j}",
                    "username": f"ut_{j}",
                    "user_verified": False,
                    "text": f"Bình luận chữ hay số {j}",
                    "like_count": j * 5,
                    "reply_count": 0,
                    "repost_count": 0,
                    "media": [],
                })

            fake_post = {
                "code": "P_CAP",
                "username": "op",
                "user_verified": False,
                "text": "Bài viết kiểm tra tối đa 10 ảnh comment",
                "like_count": 500,
                "reply_count": 33,
                "repost_count": 0,
                "media": [],
                "replies": replies,
            }

            captured = {}

            def fake_run(prompt, cfg, *, attach_files=None):
                if "attach_files" not in captured:
                    captured["attach_files"] = list(attach_files or [])
                    captured["prompt"] = prompt
                return director.AIScriptPlan(
                    title="Top 10 meme test",
                    bgm_mood="funny_upbeat",
                    scenes=[
                        director.AIScriptScene(
                            source_type="post", source_code="P_CAP", username="op",
                            display_text="Bài viết hay", tts_text="Bài viết hay", voice_role="narrator",
                        ),
                        director.AIScriptScene(
                            source_type="comment", source_code="CI_14", username="u_14",
                            display_text="Cười xỉu với tấm ảnh", tts_text="Cười xỉu với tấm ảnh",
                            voice_role="comment_female_1", use_original_image=True, meme_id=sample_meme_id,
                        ),
                    ],
                )

            with patch("pipelines.threads.director.run_agy_director", side_effect=fake_run):
                res = director.direct_script(director.DirectRequest(post_code="P_CAP"), post_data=fake_post)

            self.assertEqual(res["stats"]["vision_images_sent"], 10)
            self.assertEqual(len(captured["attach_files"]), 1)
            self.assertEqual(captured["attach_files"][0].name, "media_sheet.jpg")
            # Top liked image comments CI_14..CI_5 must be included, CI_0 must be excluded
            self.assertIn("CI_14", captured["prompt"])
            self.assertIn("M10", captured["prompt"])
            self.assertNotIn("CI_0", captured["prompt"])
            # Guardrail: comment already has photo meme -> NO overlapping green-screen meme inserted
            self.assertEqual(res["project"]["memes"], [])
            self.assertTrue(res["project"]["segments"][1]["image_path"].endswith("c_14.jpg"))

    def test_director_vision_fallback_to_text_only(self):
        from PIL import Image
        from pipelines.threads import director

        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "c1.jpg"
            Image.new("RGB", (300, 300), "blue").save(p)
            fake_post = {
                "code": "P_FB",
                "username": "op",
                "user_verified": False,
                "text": "Bài test fallback",
                "like_count": 100,
                "reply_count": 1,
                "repost_count": 0,
                "media": [],
                "replies": [
                    {
                        "code": "C1", "username": "u1", "user_verified": False,
                        "text": "Bình luận có ảnh", "like_count": 20, "reply_count": 0, "repost_count": 0,
                        "media": [{"type": "image", "url": "http://x/1.jpg", "path": str(p)}],
                    }
                ],
            }
            calls = []

            def fake_run(prompt, cfg, *, attach_files=None):
                calls.append(bool(attach_files))
                if attach_files:
                    raise RuntimeError("simulated vision timeout")
                return director.AIScriptPlan(
                    title="Fallback OK",
                    bgm_mood="chill",
                    scenes=[
                        director.AIScriptScene(
                            source_type="post", source_code="P_FB", username="op",
                            display_text="Bài test", tts_text="Bài test", voice_role="narrator",
                        )
                    ],
                )

            with patch("pipelines.threads.director.run_agy_director", side_effect=fake_run):
                res = director.direct_script(director.DirectRequest(post_code="P_FB"), post_data=fake_post)

            self.assertEqual(calls, [True, False, False])
            self.assertEqual(res["stats"]["vision_images_sent"], 0)
            self.assertEqual(res["project"]["name"], "Fallback OK")

    def test_director_excludes_author_comments_and_filler(self):
        from PIL import Image
        from pipelines.threads import director

        with tempfile.TemporaryDirectory() as tmp:
            img = Path(tmp) / "op_reply.jpg"
            Image.new("RGB", (200, 200), "white").save(img)
            fake_post = {
                "code": "P_OP",
                "username": "chu_tus",
                "user_verified": False,
                "text": "Bài viết có ảnh hỏi mọi người",
                "like_count": 200,
                "reply_count": 3,
                "repost_count": 0,
                "media": [],
                "replies": [
                    {
                        "code": "OP_CMT_1",
                        "username": "chu_tus",
                        "user_verified": False,
                        "text": "Mình gửi ảnh rồi nha",
                        "like_count": 999,
                        "reply_count": 0,
                        "repost_count": 0,
                        "media": [{"type": "image", "url": "http://x/op.jpg", "path": str(img)}],
                    },
                    {
                        "code": "FILLER_1",
                        "username": "viewer_filler",
                        "user_verified": False,
                        "text": "4K",
                        "like_count": 500,
                        "reply_count": 0,
                        "repost_count": 0,
                        "media": [],
                    },
                    {
                        "code": "REAL_CMT",
                        "username": "viewer_real",
                        "user_verified": False,
                        "text": "Cười xỉu luôn bà ơi không đỡ nổi",
                        "like_count": 80,
                        "reply_count": 0,
                        "repost_count": 0,
                        "media": [],
                    },
                ],
            }

            captured = {}

            def fake_run(prompt, cfg, *, attach_files=None):
                captured.setdefault("prompt", prompt)
                captured.setdefault("prompts", []).append(prompt)
                # Even if AI somehow emitted OP_CMT_1 as a comment, guardrail must strip it
                return director.AIScriptPlan(
                    title="Filter OP comment",
                    bgm_mood="funny_upbeat",
                    scenes=[
                        director.AIScriptScene(
                            source_type="post", source_code="P_OP", username="chu_tus",
                            display_text="Bài viết hỏi mọi người", tts_text="Bài viết hỏi mọi người",
                            voice_role="narrator",
                        ),
                        director.AIScriptScene(
                            source_type="comment", source_code="OP_CMT_1", username="chu_tus",
                            display_text="Mình gửi ảnh rồi nha", tts_text="Mình gửi ảnh rồi nha",
                            voice_role="comment_female_1",
                        ),
                        director.AIScriptScene(
                            source_type="comment", source_code="REAL_CMT", username="viewer_real",
                            display_text="Cười xỉu luôn bà ơi không đỡ nổi", tts_text="Cười xỉu luôn bà ơi không đỡ nổi",
                            voice_role="comment_male_1",
                        ),
                    ],
                )

            with patch("pipelines.threads.director.run_agy_director", side_effect=fake_run):
                res = director.direct_script(director.DirectRequest(post_code="P_OP"), post_data=fake_post)

            self.assertNotIn("OP_CMT_1", captured["prompt"])
            self.assertNotIn("FILLER_1", captured["prompt"])
            self.assertIn("REAL_CMT", captured["prompt"])
            self.assertEqual(res["stats"]["vision_images_sent"], 0)
            seg_usernames = [s["username"] for s in res["project"]["segments"]]
            self.assertEqual(seg_usernames, ["chu_tus", "viewer_real"])

    def test_threads_resilient_when_ytdlp_missing(self):
        with patch("shutil.which", return_value=None):
            parser = cli.build_parser()
            args = parser.parse_args(["web"])
            self.assertEqual(args.command, "web")
            with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
                app = web.create_app(Path(tmp))
                self.assertIsNotNone(app)


if __name__ == "__main__":
    unittest.main()
