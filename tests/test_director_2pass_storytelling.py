"""Unit tests for 2-Pass AI Directors (Writer -> Critic & Polisher), Storytelling presets & Prompt Library."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path
from unittest import mock

from core import catalog, prompt_library
from core.director_presets import BANNED_AI_PHRASES, DURATION_SPECS
from core.spec import RandomLoopBackground
from pipelines.affiliate.fusion_director import director as aff_director
from pipelines.affiliate.fusion_director import prompts as aff_prompts
from pipelines.affiliate.ingest import ProductSource, save_product_source
from pipelines.threads import director as threads_director
from pipelines.threads import prompts as threads_prompts


def _make_threads_plan(title: str, text: str) -> threads_director.AIScriptPlan:
    return threads_director.AIScriptPlan(
        title=title,
        bgm_mood="drama_tension",
        caption="Bạn đứng về phe nào?",
        hashtags=["#chuyendoisong", "#threads", "#tranhluan"],
        hook_candidates=["Hook một gây tò mò.", "Hook hai gắt hơn.", "Hook ba mở vòng lặp."],
        scenes=[
            threads_director.AIScriptScene(
                source_type="post",
                source_code="p1",
                username="tacgia",
                display_text=text,
                tts_text=text,
                voice_role="narrator",
            ),
        ],
    )


def _make_aff_plan(title: str, hook_text: str) -> aff_director.AffiliateAiPlan:
    return aff_director.AffiliateAiPlan(
        title=title,
        cta_text="Giỏ hàng góc trái 129k",
        caption="Ai cần thì xem giỏ hàng nha",
        hashtags=["#quatmini", "#giadung"],
        hook_candidates=["Đừng mua vội nếu chưa xem hết."],
        scenes=[
            aff_director.AffiliateSceneDraft(beat="hook", label="Cảnh báo trước khi mua", display_text=hook_text, tts_text=hook_text),
            aff_director.AffiliateSceneDraft(beat="context", label="Tình huống thật", display_text="Trưa đi làm nóng muốn xỉu luôn.", tts_text="Trưa đi làm nóng muốn xỉu luôn."),
            aff_director.AffiliateSceneDraft(beat="fact", label="Review thật", display_text="Khoan, tới khúc này mới cấn nè.", tts_text="Khoan, tới khúc này mới cấn nè."),
            aff_director.AffiliateSceneDraft(beat="con", label="Điểm trừ cần biết", display_text="Số ba hơi ồn trong phòng kín.", tts_text="Số ba hơi ồn trong phòng kín."),
            aff_director.AffiliateSceneDraft(beat="cta", label="Giá hôm nay: 129k", display_text="Hôm nay còn một trăm hai chín nghìn.", tts_text="Hôm nay còn một trăm hai chín nghìn."),
        ],
    )


class PromptStorytellingRulesTests(unittest.TestCase):
    def test_threads_prompt_duration_presets_and_retention_rules(self):
        post = {"source_code": "p1", "username": "tacgia", "text": "Drama công sở", "likes": 120, "has_image": False}
        comments = [{"source_code": "c1", "username": "u2", "text": "Khúc này cấn quá", "likes": 80, "has_image": False}]

        for dur_key, spec in DURATION_SPECS.items():
            prompt = threads_director._build_prompt(post, comments, {}, target_duration=dur_key)
            self.assertIn(spec.word_range, prompt)
            self.assertIn("Open Loop", prompt)
            self.assertIn("Re-hook", prompt)
            self.assertIn("Twist", prompt)
            self.assertIn("Payoff", prompt)
            for phrase in BANNED_AI_PHRASES[:4]:
                self.assertIn(phrase, prompt)

        drama_prompt = threads_director._build_prompt(post, comments, {}, story_style="drama_story")
        roast_prompt = threads_director._build_prompt(post, comments, {}, story_style="sarcastic_roast")
        self.assertIn("Hóng biến kịch tính", drama_prompt)
        self.assertIn("Cà khịa hài mặn", roast_prompt)
        self.assertNotEqual(drama_prompt, roast_prompt)

    def test_affiliate_prompt_duration_presets_and_retention_rules(self):
        src = ProductSource(
            product_id="quat_test",
            product_name="Quạt mini cầm tay",
            confirmed_price_today="129k",
            threads_notes=["Trời nóng muốn xỉu"],
            shop_facts=["Pin 4000mAh"],
            shop_reviews=["Gió mạnh, số 3 hơi ồn"],
        )
        for dur_key, spec in DURATION_SPECS.items():
            prompt = aff_director._build_fusion_prompt(src, {}, target_duration=dur_key)
            self.assertIn(spec.word_range, prompt)
            self.assertIn("Open Loop", prompt)
            self.assertIn("Re-hook", prompt)
            self.assertIn("hook_candidates", prompt)
            self.assertIn("chữa khỏi", prompt)
            for phrase in BANNED_AI_PHRASES[:4]:
                self.assertIn(phrase, prompt)


class TwoPassAndFallbackTests(unittest.TestCase):
    def test_threads_two_pass_uses_polished_result(self):
        draft_plan = _make_threads_plan("Bản nháp Pass 1", "Bản nháp ban đầu còn hơi ngắn.")
        polished_plan = _make_threads_plan("Bản đã chuốt Pass 2", "Khoan đã, sếp bắt tăng ca không lương cả tuần mà còn trừ thưởng.")
        fake_cat = catalog.AssetCatalog(
            voices={"narrator": catalog.VoiceRole(voice_id="Voice A", gender="male", role="narrator")}
        )
        with (
            mock.patch.object(threads_director.catalog, "load_catalog", return_value=fake_cat),
            mock.patch.object(
                threads_director,
                "_pick_random_background",
                return_value=RandomLoopBackground(path="bg.mp4", start=0.0),
            ),
            mock.patch.object(
                threads_director,
                "run_agy_director",
                side_effect=[draft_plan, polished_plan],
            ) as mocked_run,
        ):
            res = threads_director.direct_script(
                threads_director.DirectRequest(raw_post_username="tacgia", raw_post_text="Sếp bắt tăng ca")
            )

        self.assertEqual(mocked_run.call_count, 2)
        self.assertEqual(res["plan"]["title"], "Bản đã chuốt Pass 2")
        self.assertTrue(res["stats"]["two_pass_used"])
        self.assertFalse(res["stats"]["pass2_fallback"])
        self.assertEqual(res["stats"]["target_duration"], "standard")
        self.assertEqual(res["stats"]["story_style"], "auto")

    def test_threads_two_pass_falls_back_safely_to_pass1_on_error(self):
        draft_plan = _make_threads_plan("Bản nháp Pass 1", "Nội dung gốc từ Pass 1 vẫn chạy tốt.")
        fake_cat = catalog.AssetCatalog(
            voices={"narrator": catalog.VoiceRole(voice_id="Voice A", gender="male", role="narrator")}
        )
        with (
            mock.patch.object(threads_director.catalog, "load_catalog", return_value=fake_cat),
            mock.patch.object(
                threads_director,
                "_pick_random_background",
                return_value=RandomLoopBackground(path="bg.mp4", start=0.0),
            ),
            mock.patch.object(
                threads_director,
                "run_agy_director",
                side_effect=[draft_plan, TimeoutError("Pass 2 timeout")],
            ) as mocked_run,
        ):
            res = threads_director.direct_script(
                threads_director.DirectRequest(raw_post_username="tacgia", raw_post_text="Drama mới")
            )

        self.assertEqual(mocked_run.call_count, 2)
        self.assertEqual(res["plan"]["title"], "Bản nháp Pass 1")
        self.assertFalse(res["stats"]["two_pass_used"])
        self.assertTrue(res["stats"]["pass2_fallback"])
        self.assertTrue(any(w["type"] == "pass2_fallback" for w in res["warnings"]))

    def test_threads_single_pass_when_disabled(self):
        draft_plan = _make_threads_plan("Chỉ Pass 1", "Một lần gọi duy nhất.")
        fake_cat = catalog.AssetCatalog(
            voices={"narrator": catalog.VoiceRole(voice_id="Voice A", gender="male", role="narrator")}
        )
        with (
            mock.patch.object(threads_director.catalog, "load_catalog", return_value=fake_cat),
            mock.patch.object(
                threads_director,
                "_pick_random_background",
                return_value=RandomLoopBackground(path="bg.mp4", start=0.0),
            ),
            mock.patch.object(threads_director, "run_agy_director", return_value=draft_plan) as mocked_run,
        ):
            res = threads_director.direct_script(
                threads_director.DirectRequest(
                    raw_post_username="tacgia",
                    raw_post_text="Bài ngắn",
                    two_pass_polish=False,
                    target_duration="short",
                )
            )
        self.assertEqual(mocked_run.call_count, 1)
        self.assertFalse(res["stats"]["two_pass_used"])
        self.assertEqual(res["stats"]["target_duration"], "short")

    def test_affiliate_two_pass_and_fallback(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            save_product_source(
                ProductSource(
                    product_id="sp_2pass",
                    product_name="Quạt mini cầm tay",
                    confirmed_price_today="129k",
                    threads_notes=["Nóng quá trời"],
                    shop_facts=["Pin 4000mAh"],
                    shop_reviews=["Gió mát mạnh"],
                ),
                base_dir=base,
            )

            calls: list[str] = []

            def runner_ok(prompt: str):
                calls.append(prompt)
                if len(calls) == 1:
                    return _make_aff_plan("Nháp Affiliate", "Đừng vội mua quạt mini.")
                return _make_aff_plan("Đã chuốt Affiliate", "Mùa này đừng mua quạt mini trước khi nghe vụ này.")

            summary = aff_director.generate_fusion_draft("sp_2pass", base_dir=base, runner_fn=runner_ok)
            self.assertEqual(len(calls), 2)
            self.assertEqual(summary["draft"]["title"], "Đã chuốt Affiliate")
            self.assertTrue(summary["stats"]["two_pass_used"])
            self.assertFalse(summary["stats"]["pass2_fallback"])

            # Fallback case when Pass 2 raises
            fail_calls = 0

            def runner_fail_p2(_prompt: str):
                nonlocal fail_calls
                fail_calls += 1
                if fail_calls == 1:
                    return _make_aff_plan("Nháp an toàn", "Hook pass một giữ nguyên.")
                raise RuntimeError("agy timeout")

            summary_fb = aff_director.generate_fusion_draft("sp_2pass", base_dir=base, runner_fn=runner_fail_p2)
            self.assertEqual(fail_calls, 2)
            self.assertEqual(summary_fb["draft"]["title"], "Nháp an toàn")
            self.assertTrue(summary_fb["stats"]["pass2_fallback"])
            self.assertTrue(any(w["type"] == "pass2_fallback" for w in summary_fb["warnings"]))

            # Backward-compatible 1-pass opt-out
            single_calls = 0

            def runner_single(_prompt: str):
                nonlocal single_calls
                single_calls += 1
                return _make_aff_plan("Một bước", "Hook một bước.")

            summary_1 = aff_director.generate_fusion_draft(
                "sp_2pass",
                two_pass_polish=False,
                base_dir=base,
                runner_fn=runner_single,
            )
            self.assertEqual(single_calls, 1)
            self.assertFalse(summary_1["stats"]["two_pass_used"])


class PromptLibraryTests(unittest.TestCase):
    def test_edit_reset_and_custom_templates(self):
        with tempfile.TemporaryDirectory() as tmp:
            store_path = Path(tmp) / "prompt_templates.json"
            threads_list = prompt_library.list_templates(scope=threads_prompts.THREADS_SCOPE, store_path=store_path)
            aff_list = prompt_library.list_templates(scope=aff_prompts.AFFILIATE_SCOPE, store_path=store_path)
            self.assertGreaterEqual(len(threads_list), 7)
            self.assertGreaterEqual(len(aff_list), 7)

            # Edit builtin prompt and verify rendered output uses customization
            updated = prompt_library.update_template(
                threads_prompts.THREADS_PASS1_ID,
                content="CUSTOM_HEADER {{word_range}} {{sec_range}} {\"a\": 1}",
                store_path=store_path,
            )
            self.assertTrue(updated.is_customized)
            rendered = threads_director._build_prompt(
                {"source_code": "p1", "username": "u", "text": "t", "likes": 1, "has_image": False},
                [],
                {},
                store_path=store_path,
            )
            self.assertIn('CUSTOM_HEADER 140–185 42–55s {"a": 1}', rendered)

            # Reset restores builtin default
            restored = prompt_library.reset_template(threads_prompts.THREADS_PASS1_ID, store_path=store_path)
            self.assertFalse(restored.is_customized)
            self.assertIn("Hook + Open Loop", restored.content)

            # Create & delete custom template
            custom = prompt_library.create_template(
                scope="threads",
                stage="pass1",
                name="Mẫu custom đêm khuya",
                content="DEMO {{word_range}}",
                store_path=store_path,
            )
            self.assertFalse(custom.is_builtin)
            with self.assertRaises(ValueError):
                prompt_library.delete_template(threads_prompts.THREADS_PASS1_ID, store_path=store_path)
            prompt_library.delete_template(custom.id, store_path=store_path)
            with self.assertRaises(KeyError):
                prompt_library.get_template(custom.id, store_path=store_path)


if __name__ == "__main__":
    unittest.main()
