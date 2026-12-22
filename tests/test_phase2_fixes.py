"""Unit tests verifying Phase 2 fixes and new API endpoints."""

from __future__ import annotations

import concurrent.futures
import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from core import jobs, media
from pipelines.threads import storage
from threads_crawler import web


class Phase2FixesTests(unittest.TestCase):
    def test_normalized_music_parallel_thread_safe(self):
        mats = media.list_materials()
        if not mats["music"]:
            self.skipTest("No music files")
        src = media.safe_material(mats["music"][0]["path"], "music")
        out = media._thumb_path(src, "music-norm-v1", "m4a")
        out.unlink(missing_ok=True)
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
            results = list(ex.map(lambda _: media.normalized_music(src), range(4)))
        self.assertTrue(all(r == out and r.exists() for r in results))

    def test_jobs_clear_finished(self):
        jm = jobs.JobManager()
        j_done = jobs.Job(1, "crawl", "done", status="done")
        j_err = jobs.Job(2, "render", "err", status="error")
        j_run = jobs.Job(3, "render", "run", status="running")
        jm.jobs = {1: j_done, 2: j_err, 3: j_run}
        removed = jm.clear_finished()
        self.assertEqual(removed, 2)
        self.assertEqual(list(jm.jobs.keys()), [3])

    def test_delete_material_blocks_traversal_and_removes_file(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            app = web.create_app(Path(tmp), warm_cache=False)
            with TestClient(app) as client:
                r_bad = client.delete("/api/materials/memes/../../config.json")
                self.assertIn(r_bad.status_code, (400, 404, 405))
                r_bad_enc = client.delete("/api/materials/memes/%2e%2e%2f%2e%2e%2fconfig.json")
                self.assertIn(r_bad_enc.status_code, (400, 404, 405))

                # Create a temporary dummy file inside materials/background_videos and delete via API
                bg_dir = media.MATERIALS_DIR / "background_videos"
                bg_dir.mkdir(parents=True, exist_ok=True)
                dummy = bg_dir / "_tmp_phase2_delete_test.mp4"
                dummy.write_bytes(b"test")
                try:
                    r_del = client.delete(f"/api/materials/backgrounds/{dummy.name}")
                    self.assertEqual(r_del.status_code, 200, r_del.text)
                    self.assertFalse(dummy.exists())
                finally:
                    dummy.unlink(missing_ok=True)

    def test_bulk_post_actions_and_clear_jobs_endpoint(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            data_dir = Path(tmp)
            st = storage.Store(data_dir)
            for code in ("p1", "p2", "p3"):
                st.save({
                    "code": code, "id": code, "url": f"https://example.com/{code}",
                    "username": "tester", "user_verified": False, "text": f"text {code}",
                    "published_at": "2026-12-01T00:00:00", "like_count": 10,
                    "reply_count": 0, "repost_count": 0, "quote_count": 0,
                    "reply_to_username": None, "media": [],
                })
            st.close()

            app = web.create_app(data_dir, warm_cache=False)
            with TestClient(app) as client:
                r_star = client.post("/api/posts/bulk-star", json={"codes": ["p1", "p2"], "starred": True})
                self.assertEqual(r_star.status_code, 200)
                self.assertEqual(r_star.json()["starred"], 2)

                r_del = client.post("/api/posts/bulk-delete", json={"codes": ["p2", "p3"]})
                self.assertEqual(r_del.status_code, 200)
                self.assertEqual(r_del.json()["deleted"], 2)

                r_list = client.get("/api/posts")
                self.assertEqual([p["code"] for p in r_list.json()["items"]], ["p1"])

                r_clear = client.delete("/api/jobs/finished")
                self.assertEqual(r_clear.status_code, 200)
                self.assertIn("removed", r_clear.json())

    def test_affiliate_delete_product(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            app = web.create_app(Path(tmp), warm_cache=False)
            with TestClient(app) as client:
                r_create = client.post("/api/affiliate/products", json={
                    "product_id": "_tmp_del_prod_p2",
                    "name": "Temp Delete Product",
                    "confirmed_price_today": "199k",
                })
                self.assertEqual(r_create.status_code, 200)
                r_del = client.delete("/api/affiliate/products/_tmp_del_prod_p2")
                self.assertEqual(r_del.status_code, 200)
                r_get = client.get("/api/affiliate/products/_tmp_del_prod_p2")
                self.assertEqual(r_get.status_code, 404)


if __name__ == "__main__":
    unittest.main()
