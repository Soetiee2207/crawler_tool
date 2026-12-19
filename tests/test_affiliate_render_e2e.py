"""End-to-end tests for Phase P3: clip_sequence renderer, top_compact preset, CTA overlay & guardrails."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from core import media, renderer
from core.spec import RenderSpec
from core.validator import preflight_check
from pipelines.affiliate.fusion_director import AffiliateSceneDraft, AffiliateScriptDraft, save_draft
from pipelines.affiliate.media_vault import NoApprovedBrollError, import_self_shot
from pipelines.affiliate.review import PriceNotConfirmedError, build_render_spec


def _make_broll_clip(path: Path, color: str = "teal", duration: float = 2.5) -> Path:
    media.run([
        "ffmpeg", "-y", "-v", "error",
        "-f", "lavfi", "-i", f"color=c={color}:s=540x960:d={duration}",
        "-f", "lavfi", "-i", f"sine=frequency=500:duration={duration}",
        "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac",
        str(path),
    ])
    return path


class AffiliateRenderE2ETests(unittest.TestCase):
    def test_guardrails_block_without_broll_or_price_then_render_clip_sequence_e2e(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            pid = "sp_e2e"

            draft = AffiliateScriptDraft(
                product_id=pid,
                product_name="Bình giữ nhiệt",
                confirmed_price_today="",
                title="Review bình giữ nhiệt",
                cta_text="Giỏ hàng góc trái • 129k",
                scenes=[
                    AffiliateSceneDraft(id="s1", beat="hook", label="Threads", display_text="Ngắn gọn thôi", tts_text=""),
                    AffiliateSceneDraft(id="s2", beat="cta", label="Giá 129k", display_text="Chốt đơn", tts_text=""),
                ],
            )
            save_draft(draft, base_dir=base)

            # 1. Missing price -> PriceNotConfirmedError
            with self.assertRaises(PriceNotConfirmedError):
                build_render_spec(pid, base_dir=base)

            # 2. Confirm price, but 0 approved B-roll -> NoApprovedBrollError (NO fallback to Minecraft!)
            draft.confirmed_price_today = "129k"
            save_draft(draft, base_dir=base)
            with self.assertRaises(NoApprovedBrollError):
                build_render_spec(pid, base_dir=base)

            # 3. Add 2 self_shot clips into approved_broll/ -> build RenderSpec v1.0 & render MP4
            c1 = _make_broll_clip(base / "raw1.mp4", color="navy", duration=2.4)
            c2 = _make_broll_clip(base / "raw2.mp4", color="darkgreen", duration=2.4)
            import_self_shot(pid, c1, trim_ranges=[(0.0, 2.0)], base_dir=base)
            import_self_shot(pid, c2, trim_ranges=[(0.0, 2.0)], base_dir=base)

            spec = build_render_spec(pid, card_layout_preset="top_compact", base_dir=base)
            self.assertIsInstance(spec, RenderSpec)
            self.assertEqual(spec.background.type, "clip_sequence")
            self.assertEqual(len(spec.background.clips), 2)
            self.assertTrue(all(clip.mute_audio for clip in spec.background.clips))
            self.assertEqual(spec.card_layout_preset, "top_compact")
            self.assertEqual(len(spec.overlays), 1)

            rep = preflight_check(spec, voice_durations={"s1": 1.2, "s2": 1.2})
            self.assertEqual(rep["geometry"]["overlaps"], [])

            out_mp4 = base / "e2e_preview.mp4"
            rendered, total = renderer.render_preview(spec, out_path=out_mp4)
            self.assertTrue(rendered.is_file())
            info = media.probe(rendered)
            self.assertEqual((info["width"], info["height"]), (540, 960))
            self.assertGreater(info["duration"], 2.0)
            self.assertLess(abs(info["duration"] - total), 0.35)


if __name__ == "__main__":
    unittest.main()
