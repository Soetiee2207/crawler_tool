import json
import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from core import PROJECT_ROOT, cards, catalog, media, sanitizer as guardrails, spec, timeline
from pipelines.threads import spec_adapter, storage
from threads_crawler import cli, web


class UpgradeTests(unittest.TestCase):
    def test_sanitize_display_text(self):
        raw = "### Tiêu đề **đậm** __nghiêng__ `code` https://example.com/abc   nhiều   cách\n\n\n\nHết"
        clean = guardrails.sanitize_display_text(raw)
        self.assertNotIn("**", clean)
        self.assertNotIn("__", clean)
        self.assertNotIn("`", clean)
        self.assertNotIn("https://", clean)
        self.assertNotIn("###", clean)
        self.assertEqual(clean, "Tiêu đề đậm nghiêng code nhiều cách\n\nHết")

    def test_clamp_meme_duration(self):
        self.assertEqual(guardrails.clamp_meme_duration(None, 10.0), 3.0)
        self.assertEqual(guardrails.clamp_meme_duration(0.5, 10.0), 2.0)
        self.assertEqual(guardrails.clamp_meme_duration(9.5, 10.0), 4.0)
        self.assertEqual(guardrails.clamp_meme_duration(3.5, 1.5), 1.5)

    def test_split_segment_by_duration(self):
        seg = spec.Segment(
            kind="post",
            username="tester",
            display_text="Câu thứ nhất rất dài để kiểm tra tách đôi thẻ. Câu thứ hai cũng dài tương tự để giữ nhịp video.",
            read_text="Câu thứ nhất rất dài để kiểm tra tách đôi thẻ. Câu thứ hai cũng dài tương tự để giữ nhịp video.",
            likes=100,
            image_path="some/img.jpg",
        )
        parts = guardrails.split_segment_by_duration(seg, audio_duration=10.0, speed=1.0, max_sec=7.5)
        self.assertEqual(len(parts), 2)
        self.assertEqual(parts[0].image_path, "some/img.jpg")
        self.assertIsNone(parts[0].likes)
        self.assertIsNone(parts[1].image_path)
        self.assertEqual(parts[1].likes, 100)

    def test_voice_alternation(self):
        cat = catalog.load_catalog()
        segs = [
            spec.Segment(kind="post", username="op", display_text="Bài gốc", read_text="Bài gốc"),
            spec.Segment(kind="reply", username="c1", display_text="Cmt 1", read_text="Cmt 1"),
            spec.Segment(kind="reply", username="c2", display_text="Cmt 2", read_text="Cmt 2"),
            spec.Segment(kind="reply", username="c3", display_text="Cmt 3", read_text="Cmt 3"),
        ]
        out = guardrails.enforce_voice_alternation(segs, cat)
        gender_by_id = {v.voice_id: v.gender for v in cat.voices.values() if v.voice_id}
        genders = [gender_by_id.get(s.voice) for s in out]
        for i in range(1, len(genders)):
            self.assertNotEqual(genders[i], genders[i - 1])

    def test_catalog_merge_preserves_manual_context(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "assets_catalog.json"
            cat1 = catalog.scan_and_merge_catalog(p)
            self.assertGreater(len(cat1.memes), 0)
            cat1.memes[0].context = "ngữ cảnh tự sửa tay"
            catalog.save_catalog(cat1, p)
            cat2 = catalog.scan_and_merge_catalog(p)
            self.assertEqual(cat2.memes[0].context, "ngữ cảnh tự sửa tay")

    def test_default_card_theme_is_light(self):
        img = cards.render_card("tester", "Xin chào")
        # Check center-bottom area pixel is white (light mode)
        self.assertEqual(img.getpixel((img.width // 2, img.height - 45))[:3], (255, 255, 255))

    def test_web_app_and_ducking_ffmpeg(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            app = web.create_app(Path(tmp))
            with TestClient(app) as client:
                r_home = client.get("/")
                self.assertEqual(r_home.status_code, 200)
                self.assertIn("Threads", r_home.text)

                r_cat = client.get("/api/catalog")
                self.assertEqual(r_cat.status_code, 200)
                cat_data = r_cat.json()
                self.assertIn("memes", cat_data)
                self.assertIn("sfx", cat_data)
                self.assertIn("bgm", cat_data)

                r_cfg = client.get("/api/config")
                self.assertEqual(r_cfg.status_code, 200)
                self.assertIn(r_cfg.json()["default_theme"], ("light", "dark"))
                self.assertIn("ai_model", r_cfg.json())

    def test_ffmpeg_ducking_filter_runs(self):
        # Verify sidechaincompress filtergraph used in video.py runs cleanly in ffmpeg
        mats = media.list_materials()
        if not mats["music"]:
            self.skipTest("No music files")
        bgm = media.normalized_music(media.safe_material(mats["music"][0]["path"], "music"))
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "duck_test.mp4"
            cmd = [
                "ffmpeg", "-y", "-v", "error",
                "-f", "lavfi", "-i", "color=c=white:s=360x640:d=3",
                "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=2",
                "-i", str(bgm),
                "-filter_complex",
                "[1:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,asplit=2[fg_out][fg_sc];"
                "[2:a]atrim=0:3,asetpts=PTS-STARTPTS,volume=0.4,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[bgm_fmt];"
                "[bgm_fmt][fg_sc]sidechaincompress=threshold=0.015:ratio=10:attack=25:release=350:makeup=1[bgm_ducked];"
                "[fg_out][bgm_ducked]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.95[aout]",
                "-map", "0:v", "-map", "[aout]",
                "-t", "3", "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", str(out),
            ]
            media.run(cmd)
            self.assertTrue(out.exists())
            self.assertGreater(out.stat().st_size, 1000)

    def test_rebase_data_path_and_store_migration(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            data_dir = Path(tmp)
            old_vid = r"D:\Projects\soevibes\crawler_tool\data\videos\2026-12-01\clip.mp4"
            rebased = spec.rebase_data_path(old_vid, data_dir)
            self.assertEqual(Path(rebased), data_dir.resolve() / "videos" / "2026-12-01" / "clip.mp4")

            st = storage.Store(data_dir)
            st.db.execute(
                "INSERT INTO videos (post_code, title, path, thumb_path, duration, config_json) VALUES (?, ?, ?, ?, ?, ?)",
                ("c1", "t1", old_vid, r"D:\Projects\soevibes\crawler_tool\data\videos\2026-12-01\clip.jpg", 10.0, "{}"),
            )
            st.db.commit()
            st.close()

            st2 = storage.Store(data_dir)
            row = st2.list_videos()[0]
            self.assertEqual(Path(row["path"]), data_dir.resolve() / "videos" / "2026-12-01" / "clip.mp4")
            self.assertEqual(Path(row["thumb_path"]), data_dir.resolve() / "videos" / "2026-12-01" / "clip.jpg")
            st2.close()

    def test_timeline_edge_end_and_wait_for_memes(self):
        mats = media.list_materials()
        if not mats["memes"] or not mats["backgrounds"]:
            self.skipTest("Missing memes or backgrounds")
        seg1 = spec.Segment(id="s1", username="op", display_text="A", read_text="A")
        seg2 = spec.Segment(id="s2", username="c1", display_text="B", read_text="B")
        meme = spec.MemeItem(
            id="m1",
            path=mats["memes"][0]["path"],
            anchor=spec.Anchor(seg="s1", offset=0.0, edge="end"),
            duration=3.0,
        )
        proj = spec_adapter.Project(
            id="tl_test",
            segments=[seg1, seg2],
            memes=[meme],
            background=spec.Background(path=mats["backgrounds"][0]["path"], start=0.0),
            speed=1.0,
            gap=0.5,
            wait_for_memes=True,
        )
        tl_wait = timeline.Timeline(spec_adapter.project_to_spec(proj), {"s1": 2.0, "s2": 2.0})
        # s1 starts at LEAD_IN (0.35), reads for 2.0s (read_end=2.35), meme starts at read_end + 0.08 = 2.43
        self.assertAlmostEqual(tl_wait.seg_read_end["s1"], 2.35, places=2)
        self.assertAlmostEqual(tl_wait.memes["m1"][0], 2.35 + timeline.AFTER_TTS_PAD, places=2)
        self.assertGreaterEqual(tl_wait.seg["s2"][0], tl_wait.memes["m1"][1] + 0.49)

        proj_nowait = proj.model_copy(update={"wait_for_memes": False})
        tl_nowait = timeline.Timeline(spec_adapter.project_to_spec(proj_nowait), {"s1": 2.0, "s2": 2.0})
        self.assertAlmostEqual(tl_nowait.seg["s2"][0], 2.35 + 0.5, places=2)

    def test_preview_render_endpoint(self):
        mats = media.list_materials()
        if not mats["backgrounds"] or not mats["memes"]:
            self.skipTest("Missing backgrounds or memes")
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            app = web.create_app(Path(tmp))
            with TestClient(app) as client:
                proj = spec_adapter.Project(
                    id="test_prev",
                    segments=[spec.Segment(id="s1", username="op", display_text="Xin chào", read_text="")],
                    memes=[
                        spec.MemeItem(
                            id="m1",
                            path=mats["memes"][0]["path"],
                            anchor=spec.Anchor(seg="s1", offset=0.0, edge="end"),
                            duration=2.0,
                        )
                    ],
                    background=spec.Background(path=mats["backgrounds"][0]["path"], start=0.0),
                    silent=1.0,
                    hide_card_during_meme=True,
                )
                r = client.post("/api/preview-render", json=proj.model_dump())
                self.assertEqual(r.status_code, 200, r.text)
                url = r.json()["url"]
                self.assertTrue(url.startswith("/preview/test_prev.mp4"))
                r_vid = client.get(url)
                self.assertEqual(r_vid.status_code, 200)
                self.assertGreater(len(r_vid.content), 5000)

    def test_display_vs_tts_diff(self):
        self.assertLessEqual(
            guardrails.display_vs_tts_diff("Đi làm 3 năm lương 8tr ko nghỉ", "Đi làm ba năm lương tám triệu không nghỉ"),
            0.35,  # number word differences count slightly, let's check identical teencode
        )
        self.assertEqual(
            guardrails.display_vs_tts_diff("Nghỉ ngay đi bạn ko chịu nổi đâu", "Nghỉ ngay đi bạn không chịu nổi đâu"),
            0.0,
        )
        self.assertGreater(
            guardrails.display_vs_tts_diff(
                "khẩn đúng họ tên con ai đẻ giờ nào luôn",
                "tôi khấn toàn đúng họ tên con ai đẻ giờ nào luôn á má",
            ),
            guardrails.TEXT_MISMATCH_THRESHOLD,
        )

    def test_timeline_locks_total_and_meme_trigger_end(self):
        mats = media.list_materials()
        if not mats["memes"] or not mats["backgrounds"] or not mats["sfx"]:
            self.skipTest("Missing assets")
        seg1 = spec.Segment(id="s1", username="op", display_text="Câu một", read_text="Câu một")
        meme = spec.MemeItem(
            id="m1",
            path=mats["memes"][0]["path"],
            anchor=spec.Anchor(seg="s1", offset=0.0, edge="end"),
            trigger="end",
            duration=2.0,
        )
        sfx = spec.SfxItem(
            id="x1",
            path=mats["sfx"][0]["path"],
            anchor=spec.Anchor(seg="s1", offset=0.0, edge="end"),
            duration=5.0,
        )
        proj = spec_adapter.Project(
            id="lock_test",
            segments=[seg1],
            memes=[meme],
            sfx=[sfx],
            background=spec.Background(path=mats["backgrounds"][0]["path"], start=0.0),
            speed=1.0,
            wait_for_memes=False,
        )
        tl = timeline.Timeline(spec_adapter.project_to_spec(proj), {"s1": 4.0})
        # s1 starts 0.35, read_len=4.0 -> read_end=4.35 -> end trigger at 0.35 + 0.65*4.0 = 2.95
        self.assertAlmostEqual(tl.memes["m1"][0], 2.95, places=2)
        # total locked to segments_end (4.35) + TAIL (0.6) = 4.95, even though sfx duration=5.0
        self.assertAlmostEqual(tl.total, 4.95, places=2)
        self.assertLessEqual(tl.sfx["x1"][1], tl.total)

    def test_preflight_endpoint_and_three_bus_audio(self):
        mats = media.list_materials()
        if not mats["backgrounds"] or not mats["memes"] or not mats["sfx"] or not mats["music"]:
            self.skipTest("Missing assets")
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            app = web.create_app(Path(tmp))
            with TestClient(app) as client:
                proj = spec_adapter.Project(
                    id="pref_test",
                    segments=[spec.Segment(id="s1", username="op", display_text="Xin chào mọi người nha", read_text="Xin chào mọi người nha")],
                    memes=[
                        spec.MemeItem(
                            id="m1",
                            path=mats["memes"][0]["path"],
                            anchor=spec.Anchor(seg="s1", offset=0.0, edge="end"),
                            trigger="after_tts",
                            duration=2.0,
                            position="bottom-center",
                            volume=0.3,
                        )
                    ],
                    sfx=[spec.SfxItem(id="x1", path=mats["sfx"][0]["path"], anchor=spec.Anchor(seg="s1", offset=0.0, edge="end"), volume=0.3)],
                    music=[spec.MusicItem(id="b1", path=mats["music"][0]["path"], volume=0.28)],
                    background=spec.Background(path=mats["backgrounds"][0]["path"], start=0.0),
                    watermark="@testwm",
                )
                r_pre = client.post("/api/preflight", json=proj.model_dump())
                self.assertEqual(r_pre.status_code, 200, r_pre.text)
                rep = r_pre.json()
                self.assertEqual(rep["geometry"]["overlaps"], [])
                self.assertIsNotNone(rep["geometry"]["watermark_bbox"])
                self.assertEqual(rep["geometry"]["watermark_bbox"][1], timeline.WATERMARK_Y)
                self.assertEqual(rep["scenes"][0]["audio_owner_after_tts"], "meme_audio")
                self.assertGreaterEqual(rep["scenes"][0]["meme_start"], rep["scenes"][0]["tts_end"] + 0.07)

                r_prev = client.post("/api/preview-render", json=proj.model_dump())
                self.assertEqual(r_prev.status_code, 200, r_prev.text)

    def test_mutually_exclusive_audio_and_strict_trim(self):
        mats = media.list_materials()
        if not mats["memes"] or not mats["sfx"] or not mats["backgrounds"]:
            self.skipTest("Missing assets")
        cat = catalog.load_catalog()
        audio_meme = next((m.file_path for m in cat.memes if m.has_audio), mats["memes"][0]["path"])
        trans_sfx = next((s.file_path for s in cat.sfx if s.category == "transition"), mats["sfx"][0]["path"])
        react_sfx = next((s.file_path for s in cat.sfx if s.category == "reaction"), mats["sfx"][0]["path"])

        s1 = spec.Segment(id="s1", username="op", display_text="A", read_text="A")
        s2 = spec.Segment(id="s2", username="c1", display_text="B", read_text="B")
        m1 = spec.MemeItem(id="m1", path=audio_meme, anchor=spec.Anchor(seg="s1", edge="end"), trigger="after_tts", duration=2.5, volume=0.85)
        x_trans = spec.SfxItem(id="xt", path=trans_sfx, anchor=spec.Anchor(seg="s1", edge="start"), category="transition", duration=0.30, volume=0.35)
        x_react1 = spec.SfxItem(id="xr1", path=react_sfx, anchor=spec.Anchor(seg="s1", edge="end"), category="reaction", volume=0.85)
        x_react2 = spec.SfxItem(id="xr2", path=react_sfx, anchor=spec.Anchor(seg="s2", edge="end"), category="reaction", volume=0.85)
        x_react3 = spec.SfxItem(id="xr3", path=react_sfx, anchor=spec.Anchor(seg="s2", edge="end"), category="reaction", volume=0.85)

        proj = spec_adapter.Project(
            id="mutex_test",
            segments=[s1, s2],
            memes=[m1],
            sfx=[x_trans, x_react1, x_react2, x_react3],
            background=spec.Background(path=mats["backgrounds"][0]["path"], start=0.0),
            speed=1.0,
        )
        tl = timeline.Timeline(spec_adapter.project_to_spec(proj), {"s1": 3.0, "s2": 2.0})
        # Scene 1 has meme_audio -> transition SFX allowed, reaction SFX dropped
        self.assertEqual(tl.audio_plan["owner_by_seg"]["s1"], "meme_audio")
        self.assertIn("xt", tl.audio_plan["allowed_sfx_ids"])
        self.assertNotIn("xr1", tl.audio_plan["allowed_sfx_ids"])
        # Scene 1 meme starts strictly >= tts_end + 0.08
        self.assertGreaterEqual(tl.memes["m1"][0], tl.seg_read_end["s1"] + 0.079)
        # Scene 2 has no meme -> only 1 reaction SFX allowed, strictly trimmed <= scene_end
        self.assertEqual(tl.audio_plan["owner_by_seg"]["s2"], "reaction_sfx")
        self.assertIn("xr2", tl.audio_plan["allowed_sfx_ids"])
        self.assertNotIn("xr3", tl.audio_plan["allowed_sfx_ids"])
        self.assertLessEqual(tl.sfx["xr2"][1], tl.seg["s2"][1] + 1e-6)

    def test_meme_zone_size_bounds(self):
        mats = media.list_materials()
        if not mats["memes"]:
            self.skipTest("No memes")
        src = media.safe_material(mats["memes"][0]["path"], "memes")
        w, h = timeline.meme_size(src, 0.38)
        self.assertGreaterEqual(max(w, h), 320)
        self.assertLessEqual(w, timeline.MEME_MAX_W)
        self.assertLessEqual(h, timeline.MEME_MAX_H)

    def test_paths_locked_to_project_root_and_storage_stats(self):
        parser = cli.build_parser()
        args = parser.parse_args(["web"])
        self.assertEqual(args.data, PROJECT_ROOT / "data")
        self.assertEqual(args.profile, PROJECT_ROOT / ".browser_profile")

        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            app = web.create_app(Path(tmp))
            with TestClient(app) as client:
                r = client.get("/api/storage/stats")
                self.assertEqual(r.status_code, 200)
                data = r.json()
                self.assertEqual(Path(data["project_root"]), PROJECT_ROOT)
                self.assertIn("total_label", data)
                self.assertIn("cache_temp_label", data)


if __name__ == "__main__":
    unittest.main()
