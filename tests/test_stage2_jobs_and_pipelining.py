"""Unit tests for Stage 2 Features C & D: Persistent SQLite Job Queue, Retry Registry & TTS Pipelining."""

from __future__ import annotations

import sqlite3
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

from fastapi.testclient import TestClient

from core import jobs, tts
from threads_crawler import web


def _wait_for(predicate, timeout: float = 5.0, interval: float = 0.02) -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        if predicate():
            return True
        time.sleep(interval)
    return False


class Stage2PersistentJobsTests(unittest.TestCase):
    def test_persistence_reload_and_restart_recovery(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            db = Path(tmp) / "jobs.db"
            jm1 = jobs.JobManager(db_path=db)
            j_ok = jm1.submit("crawl", "Crawl xong", lambda _p: {"posts": 5}, detail=["q=test"])
            self.assertTrue(_wait_for(lambda: jm1.get(j_ok.id)["status"] == "done"))
            jm1.close()

            # Simulate crash leaving one running job and one queued job in SQLite
            now = time.time()
            conn = sqlite3.connect(str(db))
            conn.execute(
                """INSERT INTO jobs (queue_name, kind, title, status, progress, message,
                       detail_json, logs_json, created_at, updated_at)
                   VALUES ('render', 'demo_render', 'Stuck running', 'running', 0.4, 'Rendering',
                       '[]', '[]', ?, ?)""",
                (now, now),
            )
            conn.execute(
                """INSERT INTO jobs (queue_name, kind, title, status, progress, message,
                       detail_json, logs_json, created_at, updated_at)
                   VALUES ('render', 'demo_render', 'Stuck queued', 'queued', 0.0, 'Waiting',
                       '[]', '[]', ?, ?)""",
                (now, now),
            )
            conn.commit()
            conn.close()

            jm2 = jobs.JobManager(db_path=db)
            try:
                loaded = {j["title"]: j for j in jm2.list()}
                self.assertEqual(loaded["Crawl xong"]["status"], "done")
                self.assertEqual(loaded["Crawl xong"]["result"], {"posts": 5})

                self.assertEqual(loaded["Stuck running"]["status"], "failed")
                self.assertEqual(loaded["Stuck running"]["error"], "Interrupted by server restart")
                self.assertEqual(loaded["Stuck queued"]["status"], "failed")
                self.assertEqual(loaded["Stuck queued"]["error"], "Interrupted by server restart")
            finally:
                jm2.close()

    def test_auto_prune_limits_stored_jobs(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            db = Path(tmp) / "jobs.db"
            jm = jobs.JobManager(db_path=db, max_stored_jobs=5)
            try:
                for i in range(10):
                    j = jm.submit("crawl", f"Job {i}", lambda _p, idx=i: idx)
                    self.assertTrue(_wait_for(lambda jid=j.id: jm.get(jid)["status"] == "done"))
                conn = sqlite3.connect(str(db))
                cnt = conn.execute("SELECT COUNT(*) FROM jobs").fetchone()[0]
                conn.close()
                self.assertLessEqual(cnt, 5)
            finally:
                jm.close()

    def test_retry_registry_success_and_guards(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            db = Path(tmp) / "jobs.db"
            jm = jobs.JobManager(db_path=db)
            try:
                calls = []

                def run_demo(payload: dict):
                    attempt = len(calls) + 1
                    calls.append((attempt, payload["name"]))

                    def _fn(_p):
                        if attempt == 1:
                            raise RuntimeError("boom first attempt")
                        return {"ok": True, "name": payload["name"]}

                    return jm.submit(
                        "demo_render",
                        f"Demo: {payload['name']}",
                        _fn,
                        queue_name="render",
                        retry_payload=payload,
                    )

                jm.register_retry_handler("demo_render", run_demo)

                first = run_demo({"name": "clip1"})
                self.assertTrue(_wait_for(lambda: jm.get(first.id)["status"] == "failed"))
                first_info = jm.get(first.id)
                self.assertTrue(first_info["can_retry"])

                second = jm.retry(first.id)
                self.assertNotEqual(second.id, first.id)
                self.assertTrue(_wait_for(lambda: jm.get(second.id)["status"] == "done"))
                self.assertEqual(jm.get(second.id)["result"], {"ok": True, "name": "clip1"})

                # Non-retryable job (no handler/payload)
                plain = jm.submit("crawl", "Plain", lambda _p: "done")
                self.assertTrue(_wait_for(lambda: jm.get(plain.id)["status"] == "done"))
                self.assertFalse(jm.get(plain.id)["can_retry"])
                with self.assertRaises(ValueError):
                    jm.retry(plain.id)

                # Running job cannot be retried
                gate = threading.Event()
                running = jm.submit(
                    "demo_render",
                    "Running",
                    lambda _p: gate.wait(timeout=3.0),
                    queue_name="render",
                    retry_payload={"name": "r"},
                )
                self.assertTrue(_wait_for(lambda: jm.get(running.id)["status"] == "running"))
                with self.assertRaises(ValueError):
                    jm.retry(running.id)
                gate.set()
                self.assertTrue(_wait_for(lambda: jm.get(running.id)["status"] == "done"))
            finally:
                jm.close()

    def test_retry_api_endpoint_status_codes(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            app = web.create_app(Path(tmp), warm_cache=False)
            with TestClient(app) as client:
                r_404 = client.post("/api/jobs/999999/retry")
                self.assertEqual(r_404.status_code, 404)

                # Invalid payload cannot retry
                r_list = client.get("/api/jobs")
                self.assertEqual(r_list.status_code, 200)


class Stage2TtsPipeliningTests(unittest.TestCase):
    def test_prefetcher_warms_next_job_while_current_job_runs(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            db = Path(tmp) / "jobs.db"
            jm = jobs.JobManager(db_path=db)
            job1_started = threading.Event()
            job1_release = threading.Event()
            job2_prefetched = threading.Event()
            prefetched_texts: list[str] = []

            def fake_synth(text: str, voice: str | None = None, precision: str = "fp32"):
                prefetched_texts.append(f"{voice}:{text}")
                if text == "cau_cuoi":
                    job2_prefetched.set()
                return Path(tmp) / "fake.wav"

            try:
                with mock.patch.object(tts, "synthesize", side_effect=fake_synth):
                    def run_job1(_p):
                        job1_started.set()
                        job1_release.wait(timeout=5.0)
                        return "j1"

                    j1 = jm.submit("demo_render", "Job 1", run_job1, queue_name="render")
                    self.assertTrue(job1_started.wait(timeout=3.0))

                    j2 = jm.submit(
                        "demo_render",
                        "Job 2",
                        lambda _p: "j2",
                        queue_name="render",
                        prefetch_items=[
                            ("cau_dau", "VoiceA", "fp32"),
                            ("cau_cuoi", "VoiceB", "fp32"),
                        ],
                    )
                    # Job 2 MUST be prefetched while Job 1 is still blocked in render
                    self.assertTrue(job2_prefetched.wait(timeout=3.0), "Job 2 TTS was not prefetched during Job 1")
                    self.assertEqual(jm.get(j1.id)["status"], "running")
                    self.assertEqual(jm.get(j2.id)["status"], "queued")
                    self.assertEqual(prefetched_texts, ["VoiceA:cau_dau", "VoiceB:cau_cuoi"])

                    job1_release.set()
                    self.assertTrue(_wait_for(lambda: jm.get(j2.id)["status"] == "done"))
            finally:
                job1_release.set()
                jm.close()

    def test_prefetcher_swallows_errors_and_stops_on_cancel(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            db = Path(tmp) / "jobs.db"
            jm = jobs.JobManager(db_path=db)
            seen: list[str] = []

            def failing_synth(text: str, voice: str | None = None, precision: str = "fp32"):
                seen.append(text)
                raise RuntimeError("transient tts failure")

            try:
                with mock.patch.object(tts, "synthesize", side_effect=failing_synth):
                    # Direct test of early stop via should_stop
                    stop_flag = {"stop": False}

                    def stop_after_first(text: str, voice: str | None = None, precision: str = "fp32"):
                        seen.append(text)
                        stop_flag["stop"] = True
                        raise RuntimeError("fail once")

                    with mock.patch.object(tts, "synthesize", side_effect=stop_after_first):
                        count = tts.prefetch_batch(
                            [("t1", "V", "fp32"), ("t2", "V", "fp32")],
                            should_stop=lambda: stop_flag["stop"],
                        )
                    self.assertEqual(count, 0)
                    self.assertEqual(seen, ["t1"])
            finally:
                jm.close()


if __name__ == "__main__":
    unittest.main()
