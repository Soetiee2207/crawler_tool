"""Unit tests for Phase P1: Affiliate media_vault, downloader, state machine, broll_builder."""

from __future__ import annotations

import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from core import media
from pipelines.affiliate.media_vault import (
    DownloadFailedError,
    DuplicateVideoError,
    NoApprovedBrollError,
    YtDlpNotInstalledError,
    approve_video,
    build_clips,
    download_reference_video,
    generate_dm_template,
    import_self_shot,
    load_manifest,
    mark_contacted,
    reject_video,
)
from pipelines.affiliate.paths import get_product_paths


def _make_dummy_mp4(path: Path, duration: float = 2.5) -> Path:
    media.run([
        "ffmpeg", "-y", "-v", "error",
        "-f", "lavfi", "-i", f"color=c=blue:s=360x640:d={duration}",
        "-f", "lavfi", "-i", f"sine=frequency=440:duration={duration}",
        "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac",
        str(path),
    ])
    return path


class AffiliateVaultTests(unittest.TestCase):
    def test_state_machine_physical_folders_and_guardrail(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            pid = "sp_quat_mini"
            paths = get_product_paths(pid, base_dir=base)
            paths.ensure_dirs()

            # Create a dummy crawled video in reference_pending via mocked yt-dlp
            sample_src = _make_dummy_mp4(base / "source_clip.mp4", duration=3.0)

            def fake_ytdlp(cmd, **_kwargs):
                # Output template is second-to-last arg
                out_tmpl = cmd[-2]
                out_dir = Path(out_tmpl).parent
                dl_file = out_dir / "7449001.mp4"
                dl_file.write_bytes(sample_src.read_bytes())
                (out_dir / "7449001.info.json").write_text(
                    json.dumps({"id": "7449001", "uploader_id": "review_tam", "title": "Test quạt"}),
                    encoding="utf-8",
                )
                return subprocess.CompletedProcess(cmd, 0, stdout="", stderr="")

            with patch("pipelines.affiliate.media_vault.downloader._find_ytdlp_cmd", return_value=["yt-dlp"]), \
                 patch("pipelines.affiliate.media_vault.downloader._run_ytdlp", side_effect=fake_ytdlp):
                item = download_reference_video(pid, "https://www.tiktok.com/@review_tam/video/7449001", base_dir=base)

            self.assertEqual(item.status, "pending")
            self.assertTrue((paths.reference_pending_dir / "ref_7449001.mp4").is_file())
            self.assertFalse((paths.approved_broll_dir / "ref_7449001.mp4").exists())

            # Hard Guardrail: pending video CANNOT be used by broll_builder
            with self.assertRaises(NoApprovedBrollError):
                build_clips(pid, base_dir=base)

            # Duplicate download prevention (sha256 / id)
            with patch("pipelines.affiliate.media_vault.downloader._find_ytdlp_cmd", return_value=["yt-dlp"]), \
                 patch("pipelines.affiliate.media_vault.downloader._run_ytdlp", side_effect=fake_ytdlp):
                with self.assertRaises(DuplicateVideoError):
                    download_reference_video(pid, "https://www.tiktok.com/@review_tam/video/7449001", base_dir=base)

            # Transition pending -> contacted -> approved moves files into approved_broll/
            contacted = mark_contacted(pid, item.video_id, base_dir=base)
            self.assertEqual(contacted.status, "contacted")

            proof_img = base / "proof.png"
            proof_img.write_bytes(b"fake-png-bytes")
            approved = approve_video(
                pid,
                item.video_id,
                permission_note="Creator đồng ý DM ngày 17/12",
                trim_ranges=[(0.5, 2.5)],
                proof_src_path=proof_img,
                base_dir=base,
            )
            self.assertEqual(approved.status, "approved")
            self.assertFalse((paths.reference_pending_dir / "ref_7449001.mp4").exists())
            self.assertTrue((paths.approved_broll_dir / "ref_7449001.mp4").is_file())
            self.assertTrue((paths.media_dir / approved.permission_proof_path).is_file())

            # broll_builder returns valid muted ClipItem strictly inside approved_broll/
            clips = build_clips(pid, base_dir=base)
            self.assertEqual(len(clips), 1)
            self.assertTrue(clips[0].mute_audio)
            self.assertEqual((clips[0].start, clips[0].end), (0.5, 2.5))
            self.assertTrue(Path(clips[0].path).resolve().is_relative_to(paths.approved_broll_dir.resolve()))

            # Rejecting moves file back to reference_pending/ and locks broll_builder again
            rejected = reject_video(pid, item.video_id, reason="Creator đổi ý", base_dir=base)
            self.assertEqual(rejected.status, "rejected")
            self.assertTrue((paths.reference_pending_dir / "ref_7449001.mp4").is_file())
            self.assertFalse((paths.approved_broll_dir / "ref_7449001.mp4").exists())
            with self.assertRaises(NoApprovedBrollError):
                build_clips(pid, base_dir=base)

    def test_self_shot_and_dm_template(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            pid = "sp_self"
            src = _make_dummy_mp4(base / "my_hand.mp4", duration=2.2)
            item = import_self_shot(pid, src, caption="Tự quay mở hộp", trim_ranges=[(0.2, 2.0)], base_dir=base)
            self.assertEqual(item.status, "self_shot")
            clips = build_clips(pid, base_dir=base)
            self.assertEqual(len(clips), 1)
            self.assertTrue(clips[0].mute_audio)

            dm = generate_dm_template("review_co_tam", "https://tiktok.com/@review_co_tam/video/123", "Quạt mini")
            self.assertIn("@review_co_tam", dm)
            self.assertIn("Quạt mini", dm)
            self.assertIn("2–4 giây", dm)

    def test_downloader_errors_when_missing_or_timeout(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            with patch("pipelines.affiliate.media_vault.downloader._find_ytdlp_cmd", side_effect=YtDlpNotInstalledError("missing")):
                with self.assertRaises(YtDlpNotInstalledError):
                    download_reference_video("sp1", "https://www.tiktok.com/@a/video/1", base_dir=base)

            with patch("pipelines.affiliate.media_vault.downloader._find_ytdlp_cmd", return_value=["yt-dlp"]), \
                 patch("pipelines.affiliate.media_vault.downloader._run_ytdlp", side_effect=subprocess.TimeoutExpired(["yt-dlp"], 5)):
                with self.assertRaises(DownloadFailedError):
                    download_reference_video("sp1", "https://www.tiktok.com/@a/video/1", timeout=5, base_dir=base)


if __name__ == "__main__":
    unittest.main()
