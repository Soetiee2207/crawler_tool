"""Unit tests for Stage 2: Hook/Retention prompt upgrades, meme duration clamp & Caption/Hashtags."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path
from unittest import mock

from core import catalog, sanitizer
from core.spec import RandomLoopBackground, Segment
from pipelines.affiliate.fusion_director.director import (
    AffiliateAiPlan,
    AffiliateSceneDraft,
    AffiliateScriptDraft,
    _build_fusion_prompt,
    generate_fusion_draft,
)
from pipelines.affiliate.ingest import ProductSource, save_product_source
from pipelines.threads import director as threads_director
from pipelines.threads.spec_adapter import Project


class Stage2SchemaAndCompatTests(unittest.TestCase):
    def test_threads_schema_backward_compatible_without_caption_or_hashtags(self):
        plan = threads_director.AIScriptPlan.model_validate({
            "title": "Video cu",
            "bgm_mood": "funny_upbeat",
            "scenes": [
                {
                    "source_type": "post",
                    "source_code": "p1",
                    "username": "user1",
                    "display_text": "Noi dung cu",
                    "tts_text": "Noi dung cu",
                    "voice_role": "narrator",
                }
            ],
        })
        self.assertEqual(plan.caption, "")
        self.assertEqual(plan.hashtags, [])

        proj = Project.model_validate({
            "segments": [{"username": "user1", "display_text": "Hi"}],
            "background": {"path": "bg.mp4", "start": 0.0},
        })
        self.assertEqual(proj.caption, "")
        self.assertEqual(proj.hashtags, [])

    def test_affiliate_schema_backward_compatible_without_caption_or_hashtags(self):
        ai_plan = AffiliateAiPlan.model_validate({
            "title": "Aff cu",
            "cta_text": "Xem gio hang",
            "scenes": [
                {"beat": "hook", "label": "Hook", "display_text": "A", "tts_text": "A"},
                {"beat": "fact", "label": "Fact", "display_text": "B", "tts_text": "B"},
                {"beat": "cta", "label": "CTA", "display_text": "C", "tts_text": "C"},
            ],
        })
        self.assertEqual(ai_plan.caption, "")
        self.assertEqual(ai_plan.hashtags, [])

        draft = AffiliateScriptDraft.model_validate({
            "product_id": "sp1",
            "product_name": "San pham 1",
            "title": "Aff cu",
            "scenes": [],
        })
        self.assertEqual(draft.caption, "")
        self.assertEqual(draft.hashtags, [])

    def test_meme_duration_description_updated(self):
        desc = threads_director.AIScriptScene.model_fields["meme_duration"].description or ""
        self.assertIn("1.2", desc)
        self.assertIn("2.2", desc)

    def test_clamp_meme_duration_supports_custom_bounds(self):
        # Default behavior preserved
        self.assertEqual(sanitizer.clamp_meme_duration(None, 10.0), 3.0)
        self.assertEqual(sanitizer.clamp_meme_duration(0.5, 10.0), 2.0)
        self.assertEqual(sanitizer.clamp_meme_duration(9.0, 10.0), 4.0)
        # Stage 2 tighter retention bounds
        self.assertEqual(sanitizer.clamp_meme_duration(None, 10.0, min_sec=1.2, max_sec=2.2, default_sec=1.8), 1.8)
        self.assertEqual(sanitizer.clamp_meme_duration(0.5, 10.0, min_sec=1.2, max_sec=2.2, default_sec=1.8), 1.2)
        self.assertEqual(sanitizer.clamp_meme_duration(3.5, 10.0, min_sec=1.2, max_sec=2.2, default_sec=1.8), 2.2)
        self.assertEqual(sanitizer.clamp_meme_duration(2.0, 1.4, min_sec=1.2, max_sec=2.2, default_sec=1.8), 1.4)


class Stage2PromptRulesTests(unittest.TestCase):
    def test_threads_prompt_contains_hook_retention_and_caption_rules(self):
        post = {"source_code": "p1", "username": "tacgia", "text": "test", "likes": 100, "has_image": False}
        comments = [{"source_code": "c1", "username": "u2", "text": "cmt", "likes": 50, "has_image": False}]
        for has_sheet in (False, True):
            prompt = threads_director._build_prompt(post, comments, {}, has_sheet=has_sheet)
            self.assertIn("140–185", prompt)
            self.assertIn("Open Loop", prompt)
            self.assertIn("Re-hook", prompt)
            self.assertIn("1.2 đến 2.2", prompt)
            self.assertIn("caption", prompt)
            self.assertIn("hashtags", prompt)
            self.assertIn("#fyp", prompt)
            if has_sheet:
                self.assertIn("media_sheet.jpg", prompt)
        short_prompt = threads_director._build_prompt(post, comments, {}, target_duration="short")
        self.assertIn("95–125", short_prompt)

    def test_affiliate_prompt_contains_ugc_hook_retention_and_caption_rules(self):
        src = ProductSource(
            product_id="quat_mini",
            product_name="Quạt mini cầm tay",
            confirmed_price_today="129k",
            threads_notes=["Trời nóng muốn xỉu"],
            shop_facts=["Pin 4000mAh"],
            shop_reviews=["Gió mạnh, hơi ồn số 3"],
        )
        prompt = _build_fusion_prompt(src, {})
        self.assertIn("140–185", prompt)
        self.assertIn("15 từ", prompt)
        self.assertIn("Open Loop", prompt)
        self.assertIn("Re-hook", prompt)
        self.assertIn("Hôm nay mình review", prompt)
        self.assertIn("ai nên mua / ai không nên mua", prompt)
        self.assertIn("chữa khỏi", prompt)
        self.assertIn("caption", prompt)
        self.assertIn("hashtags", prompt)
        self.assertIn("#fyp", prompt)
        short_prompt = _build_fusion_prompt(src, {}, target_duration="short")
        self.assertIn("95–125", short_prompt)


class Stage2DirectorFlowTests(unittest.TestCase):
    def test_threads_direct_script_passes_caption_hashtags_and_clamps_meme(self):
        fake_cat = catalog.AssetCatalog(
            memes=[
                catalog.MemeAsset(
                    id="m1",
                    file_path="memes/test.mp4",
                    context="funny",
                    default_duration=3.5,
                    has_audio=False,
                )
            ],
            voices={
                "narrator": catalog.VoiceRole(voice_id="Voice A", gender="male", role="narrator"),
                "comment_female_1": catalog.VoiceRole(voice_id="Voice B", gender="female", role="c1"),
            },
        )
        fake_plan = threads_director.AIScriptPlan(
            title="Chuyện khó tin",
            bgm_mood="funny_upbeat",
            caption="Bạn chọn phe nào trong vụ này?",
            hashtags=["#fyp", "chuyencongso", "#DramaThreads", "#chuyencongso", "#cuocsong", "#xuhuong"],
            scenes=[
                threads_director.AIScriptScene(
                    source_type="post",
                    source_code="p1",
                    username="tacgia",
                    display_text="Sếp bắt tăng ca không lương cả tuần.",
                    tts_text="Sếp bắt tăng ca không lương cả tuần.",
                    voice_role="narrator",
                    meme_id="m1",
                    meme_duration=3.8,
                ),
            ],
        )
        with (
            mock.patch.object(threads_director.catalog, "load_catalog", return_value=fake_cat),
            mock.patch.object(threads_director, "run_agy_director", return_value=fake_plan),
            mock.patch.object(
                threads_director,
                "_pick_random_background",
                return_value=RandomLoopBackground(path="bg.mp4", start=0.0),
            ),
            mock.patch.object(threads_director.media, "safe_material", return_value=Path("test.mp4")),
            mock.patch.object(threads_director.media, "probe", return_value={"duration": 10.0}),
        ):
            res = threads_director.direct_script(
                threads_director.DirectRequest(raw_post_username="tacgia", raw_post_text="Sếp bắt tăng ca"),
            )

        proj = Project.model_validate(res["project"])
        self.assertEqual(proj.caption, "Bạn chọn phe nào trong vụ này?")
        self.assertEqual(proj.hashtags, ["#chuyencongso", "#DramaThreads", "#cuocsong"])
        self.assertEqual(len(proj.memes), 1)
        self.assertEqual(proj.memes[0].duration, 2.2)

    def test_affiliate_generate_fusion_draft_saves_caption_and_hashtags(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            save_product_source(
                ProductSource(
                    product_id="quat_01",
                    product_name="Quạt cầm tay",
                    confirmed_price_today="129k",
                    threads_notes=["Nóng quá"],
                    shop_facts=["Pin 4000mAh"],
                    shop_reviews=["Gió mát"],
                ),
                base_dir=base,
            )
            fake_plan = AffiliateAiPlan(
                title="Quạt mini có đáng mua?",
                cta_text="Giỏ hàng góc trái 129k",
                caption="Mùa nóng này ai đang tìm quạt thì tham khảo thử nha!",
                hashtags=["fyp", "#quatmini", "QuatCamTay", "#viral", "#doDungMuaHe"],
                scenes=[
                    AffiliateSceneDraft(beat="hook", label="Hook", display_text="Đừng mua quạt mini nếu chưa biết điều này", tts_text="Đừng mua quạt mini nếu chưa biết điều này"),
                    AffiliateSceneDraft(beat="fact", label="Fact", display_text="Pin bốn nghìn dùng cả buổi", tts_text="Pin bốn nghìn dùng cả buổi"),
                    AffiliateSceneDraft(beat="cta", label="CTA", display_text="Hôm nay chỉ một trăm hai chín ca", tts_text="Hôm nay chỉ một trăm hai chín ca"),
                ],
            )
            summary = generate_fusion_draft("quat_01", base_dir=base, runner_fn=lambda _p: fake_plan)
            draft = summary["draft"]
            self.assertEqual(draft["caption"], "Mùa nóng này ai đang tìm quạt thì tham khảo thử nha!")
            self.assertEqual(draft["hashtags"], ["#quatmini", "#QuatCamTay", "#doDungMuaHe"])


if __name__ == "__main__":
    unittest.main()
