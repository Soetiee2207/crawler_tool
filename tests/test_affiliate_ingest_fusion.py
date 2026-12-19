"""Unit tests for Phase P2: Affiliate PII sanitization, dual-source ingest, AI Fusion & risky claims."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from pipelines.affiliate.fusion_director import (
    AffiliateAiPlan,
    AffiliateSceneDraft,
    check_risky_claims,
    generate_fusion_draft,
)
from pipelines.affiliate.ingest import (
    ReceiverIngestPayload,
    ingest_from_receiver,
    load_product_source,
    sanitize_review_record,
)
from threads_crawler import web


class AffiliateIngestFusionTests(unittest.TestCase):
    def test_pii_stripping_on_ingest(self):
        cleaned = sanitize_review_record({
            "avatar_url": "https://cdn.example.com/av.jpg",
            "author_name": "Nguyễn Văn A",
            "username": "user123",
            "text": "@minh_anh ơi gọi 0912345678 hoặc mail abc@test.com xem https://spam.link",
        })
        self.assertNotIn("avatar_url", cleaned)
        self.assertNotIn("author_name", cleaned)
        self.assertNotIn("username", cleaned)
        self.assertNotIn("@minh_anh", cleaned["text"])
        self.assertNotIn("0912345678", cleaned["text"])
        self.assertNotIn("abc@test.com", cleaned["text"])
        self.assertNotIn("https://spam.link", cleaned["text"])

        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            ingest_from_receiver(
                ReceiverIngestPayload(
                    product_id="sp_01",
                    product_name="Quạt mini",
                    source_kind="tiktok_shop",
                    confirmed_price_today="149k",
                    items=[{"author_name": "Ẩn danh", "avatar_url": "http://x/a.png", "text": "Khách: mát êm nha 0987654321"}],
                ),
                base_dir=base,
            )
            saved = load_product_source("sp_01", base_dir=base)
            self.assertIsNotNone(saved)
            self.assertNotIn("0987654321", saved.shop_reviews[0])

    def test_risky_claims_detection_and_fusion_draft(self):
        hits = check_risky_claims([
            {"id": "s1", "display_text": "Sản phẩm trị dứt điểm 100%, cam kết 100% rẻ nhất thị trường", "tts_text": "Sản phẩm trị dứt điểm"}
        ])
        phrases = {h.matched_phrase.lower() for h in hits}
        self.assertIn("trị dứt điểm", phrases)
        self.assertIn("cam kết 100%", phrases)
        self.assertIn("rẻ nhất thị trường", phrases)

        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            ingest_from_receiver(
                ReceiverIngestPayload(
                    product_id="sp_fusion",
                    product_name="Đèn bàn học",
                    source_kind="threads",
                    confirmed_price_today="199k",
                    raw_text="Ngồi học đêm đau mắt quá mấy bà ơi",
                ),
                base_dir=base,
            )

            def fake_ai(_prompt: str) -> AffiliateAiPlan:
                words_30 = "Ánh sáng dịu mắt cực kỳ phù hợp cho bạn nào hay làm việc khuya hoặc ôn thi."
                return AffiliateAiPlan(
                    title="Đèn bàn học chống cận",
                    bgm_mood="chill",
                    cta_text="Giỏ hàng góc trái • Giá 199k",
                    scenes=[
                        AffiliateSceneDraft(
                            id="a1", beat="hook", label="Threads Insight",
                            display_text=words_30, tts_text=words_30,
                        ),
                        AffiliateSceneDraft(
                            id="a2", beat="fact", label="Thông số",
                            display_text="Pin sạc 4000mAh dùng liên tục 8 giờ không chập chờn.",
                            tts_text="Pin sạc bốn nghìn dùng liên tục tám giờ không chập chờn.",
                        ),
                        AffiliateSceneDraft(
                            id="a3", beat="con", label="Nhược điểm thật",
                            display_text="Điểm trừ là thân đèn hơi nhẹ nếu để ngoài gió mạnh.",
                            tts_text="Điểm trừ là thân đèn hơi nhẹ nếu để ngoài gió mạnh.",
                        ),
                        AffiliateSceneDraft(
                            id="a4", beat="cta", label="Giá hôm nay: 199k",
                            display_text="Hôm nay giá đang 199k, bạn tham khảo trong giỏ hàng góc trái nhé.",
                            tts_text="Hôm nay giá đang một trăm chín chín ca, bạn tham khảo trong giỏ hàng góc trái nhé.",
                        ),
                    ],
                )

            summary = generate_fusion_draft("sp_fusion", base_dir=base, runner_fn=fake_ai)
            self.assertEqual(summary["stats"]["scene_count"], 4)
            self.assertEqual(summary["risky_claims"], [])

    def test_affiliate_api_routes_isolated_and_mounted(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            app = web.create_app(Path(tmp))
            with TestClient(app) as client:
                r = client.get("/api/affiliate/bookmarklet")
                self.assertEqual(r.status_code, 200)
                self.assertIn("/api/affiliate/ingest/receive", r.json()["snippet"])


if __name__ == "__main__":
    unittest.main()
