"""Unit tests for Stage 1: Anti-duplication / metadata stripping & dynamic voice selection."""

from __future__ import annotations

import re
import unittest
from pathlib import Path
from unittest import mock

from core import config, renderer, spec, tts
from core.timeline import H, W


class Stage1AntiDupTests(unittest.TestCase):
    def test_disabled_anti_dup_returns_empty_filter(self):
        flt, meta = renderer._build_anti_dup_filters(spec.AntiDupConfig(enabled=False))
        self.assertEqual(flt, "")
        self.assertFalse(meta["enabled"])

    def test_enabled_anti_dup_bounds_and_even_scale(self):
        cfg = spec.AntiDupConfig(
            enabled=True,
            zoom_min=1.01,
            zoom_max=1.03,
            brightness_delta=0.025,
            contrast_delta=0.03,
            saturation_delta=0.03,
            allow_hflip=False,
            seed=42,
        )
        flt, meta = renderer._build_anti_dup_filters(cfg)
        self.assertTrue(meta["enabled"])
        self.assertFalse(meta["hflip"])
        self.assertNotIn("hflip", flt)

        m_scale = re.search(r"scale=(\d+):(\d+):flags=bicubic,crop=(\d+):(\d+):(\d+):(\d+)", flt)
        self.assertIsNotNone(m_scale, f"Expected scale+crop in filter: {flt}")
        zw, zh, cw, ch, ox, oy = (int(x) for x in m_scale.groups())
        self.assertEqual(zw % 2, 0)
        self.assertEqual(zh % 2, 0)
        self.assertEqual((cw, ch), (W, H))
        self.assertGreaterEqual(zw, W)
        self.assertGreaterEqual(zh, H)
        self.assertLessEqual(ox, zw - W)
        self.assertLessEqual(oy, zh - H)

        m_eq = re.search(r"eq=brightness=(-?\d+\.\d+):contrast=(\d+\.\d+):saturation=(\d+\.\d+)", flt)
        self.assertIsNotNone(m_eq, f"Expected eq filter in: {flt}")
        b, c, s = (float(x) for x in m_eq.groups())
        self.assertLessEqual(abs(b), 0.0251)
        self.assertLessEqual(abs(c - 1.0), 0.0301)
        self.assertLessEqual(abs(s - 1.0), 0.0301)

    def test_hflip_only_when_allowed(self):
        saw_flip = False
        for seed in range(50):
            flt, meta = renderer._build_anti_dup_filters(
                spec.AntiDupConfig(enabled=True, allow_hflip=True, seed=seed)
            )
            self.assertEqual("hflip" in flt, meta["hflip"])
            if meta["hflip"]:
                saw_flip = True
        self.assertTrue(saw_flip, "Expected at least one seed to apply hflip when allow_hflip=True")

    def test_resolve_anti_dup_prefers_spec_over_app_config(self):
        app_cfg = config.AppConfig(anti_dup_enabled=False, anti_dup_hflip=False)
        base_spec = spec.RenderSpec(
            segments=[spec.Segment(username="u", display_text="hi")],
            background=spec.RandomLoopBackground(path="bg.mp4", start=0.0),
            anti_dup=None,
        )
        resolved = renderer._resolve_anti_dup(base_spec, app_cfg)
        self.assertFalse(resolved.enabled)
        self.assertFalse(resolved.allow_hflip)

        override = spec.AntiDupConfig(enabled=True, allow_hflip=True, seed=7)
        resolved2 = renderer._resolve_anti_dup(base_spec.model_copy(update={"anti_dup": override}), app_cfg)
        self.assertTrue(resolved2.enabled)
        self.assertTrue(resolved2.allow_hflip)
        self.assertEqual(resolved2.seed, 7)

    def test_renderer_tail_args_strip_metadata(self):
        src = Path(renderer.__file__).read_text(encoding="utf-8")
        for flag in ('"-map_metadata", "-1"', '"-map_chapters", "-1"', '"-fflags", "+bitexact"'):
            self.assertIn(flag, src)


class Stage1DynamicVoiceTests(unittest.TestCase):
    def test_no_hardcoded_default_voice_constant(self):
        self.assertFalse(hasattr(tts, "DEFAULT_VOICE"))

    def test_get_default_voice_prefers_valid_config_else_first_available(self):
        fake_voices = [
            {"id": "Voice A", "label": "Voice A", "gender": "male", "featured": 1},
            {"id": "Voice B", "label": "Voice B", "gender": "female", "featured": 2},
        ]
        with mock.patch.object(tts, "list_voices", return_value=fake_voices):
            with mock.patch.object(config, "load_config", return_value=config.AppConfig(default_voice="Voice B")):
                self.assertEqual(tts.get_default_voice(), "Voice B")

            with mock.patch.object(config, "load_config", return_value=config.AppConfig(default_voice="")):
                self.assertEqual(tts.get_default_voice(), "Voice A")

            with mock.patch.object(config, "load_config", return_value=config.AppConfig(default_voice="Missing")):
                self.assertEqual(tts.get_default_voice(), "Voice A")

    def test_render_spec_uses_dynamic_default_voice(self):
        with mock.patch.object(tts, "get_default_voice", return_value="Voice Dynamic"):
            rs = spec.RenderSpec(
                segments=[spec.Segment(username="u", display_text="hi")],
                background=spec.RandomLoopBackground(path="bg.mp4", start=0.0),
            )
            self.assertEqual(rs.voice, "Voice Dynamic")


if __name__ == "__main__":
    unittest.main()
