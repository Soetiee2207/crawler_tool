"""Persistent background job runner (SQLite-backed) with retry registry & TTS prefetching."""

from __future__ import annotations

import collections
import json
import logging
import sqlite3
import threading
import time
import traceback
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any, Callable

from . import PROJECT_ROOT, tts

log = logging.getLogger(__name__)

ProgressFn = Callable[[float, str], None]
PrefetchItem = tuple[str, str | None, str]
PrefetchFn = Callable[[Callable[[], bool]], Any]
RetryHandler = Callable[[dict[str, Any]], "Job"]

DEFAULT_JOBS_DB = PROJECT_ROOT / ".cache" / "jobs.db"
MAX_STORED_JOBS = 200
MAX_LOG_LINES = 100
PROGRESS_PERSIST_INTERVAL = 0.5
PROGRESS_PERSIST_DELTA = 0.05

_FINISHED_STATUSES = ("done", "failed", "error", "cancelled")

_JOBS_SCHEMA = """
CREATE TABLE IF NOT EXISTS jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    queue_name TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued',
    progress REAL NOT NULL DEFAULT 0.0,
    message TEXT NOT NULL DEFAULT 'Đang chờ...',
    detail_json TEXT NOT NULL DEFAULT '[]',
    logs_json TEXT NOT NULL DEFAULT '[]',
    result_json TEXT,
    error TEXT,
    retry_payload_json TEXT,
    created_at REAL NOT NULL,
    started_at REAL,
    finished_at REAL,
    updated_at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status);
CREATE INDEX IF NOT EXISTS idx_jobs_updated ON jobs(updated_at);
"""


@dataclass
class Job:
    id: int
    kind: str
    title: str
    status: str = "queued"  # queued | running | done | failed | cancelled
    progress: float = 0.0
    message: str = "Đang chờ..."
    result: Any = None
    error: str | None = None
    detail: list[str] = field(default_factory=list)
    log: list[list] = field(default_factory=list)
    created_at: float = field(default_factory=time.time)
    started_at: float | None = None
    finished_at: float | None = None
    cancel_requested: bool = False
    queue_name: str = ""
    updated_at: float = field(default_factory=time.time)
    retry_payload: dict[str, Any] | None = field(default=None, repr=False)

    def note(self, msg: str) -> None:
        now = time.time()
        self.message = msg
        self.updated_at = now
        if not self.log or self.log[-1][1] != msg:
            self.log.append([now, msg])
            if len(self.log) > MAX_LOG_LINES:
                del self.log[:-MAX_LOG_LINES]


class JobCancelled(Exception):
    """Ném ra từ hàm báo tiến độ khi người dùng hủy tác vụ đang chạy."""


@dataclass
class _QueueEntry:
    job: Job
    fn: Callable[[ProgressFn], Any]
    prefetch_items: list[PrefetchItem] | None = None
    prefetch_fn: PrefetchFn | None = None
    prefetched: bool = False


class JobQueue:
    """One sequential worker thread per queue, with optional lookahead prefetch worker."""

    def __init__(
        self,
        name: str,
        *,
        on_persist: Callable[[Job], None] | None = None,
        enable_prefetch: bool = False,
    ) -> None:
        self.name = name
        self._on_persist = on_persist
        self._cond = threading.Condition()
        self._entries: collections.deque[_QueueEntry] = collections.deque()
        threading.Thread(target=self._worker, name=f"jobs-{name}", daemon=True).start()
        if enable_prefetch:
            threading.Thread(target=self._prefetch_worker, name=f"jobs-{name}-prefetch", daemon=True).start()

    def put(
        self,
        job: Job,
        fn: Callable[[ProgressFn], Any],
        *,
        prefetch_items: list[PrefetchItem] | None = None,
        prefetch_fn: PrefetchFn | None = None,
    ) -> None:
        entry = _QueueEntry(
            job=job,
            fn=fn,
            prefetch_items=prefetch_items,
            prefetch_fn=prefetch_fn,
        )
        with self._cond:
            self._entries.append(entry)
            self._cond.notify_all()

    def _persist(self, job: Job) -> None:
        if self._on_persist is not None:
            try:
                self._on_persist(job)
            except Exception as e:
                log.warning("Không lưu được trạng thái job %s: %s", job.id, e)

    def _worker(self) -> None:
        while True:
            with self._cond:
                while not self._entries:
                    self._cond.wait()
                entry = self._entries.popleft()
                self._cond.notify_all()

            job, fn = entry.job, entry.fn
            if job.cancel_requested:
                if job.status != "cancelled":
                    job.status = "cancelled"
                    job.finished_at = time.time()
                    job.note("Đã hủy khi đang chờ")
                    self._persist(job)
                continue

            now = time.time()
            job.status, job.started_at, job.updated_at = "running", now, now
            job.note("Bắt đầu")
            self._persist(job)

            last_persist_t = now
            last_persist_p = job.progress

            def progress(frac: float, msg: str, job: Job = job) -> None:
                nonlocal last_persist_t, last_persist_p
                if job.cancel_requested:
                    raise JobCancelled
                job.progress = max(0.0, min(1.0, frac))
                job.note(msg)
                cur_t = time.time()
                if (
                    cur_t - last_persist_t >= PROGRESS_PERSIST_INTERVAL
                    or abs(job.progress - last_persist_p) >= PROGRESS_PERSIST_DELTA
                ):
                    last_persist_t = cur_t
                    last_persist_p = job.progress
                    self._persist(job)

            try:
                job.result = fn(progress)
                job.status, job.progress = "done", 1.0
                job.note("Xong")
            except JobCancelled:
                job.status = "cancelled"
                job.note("Đã dừng")
            except Exception as e:
                log.error("Job %s lỗi:\n%s", job.id, traceback.format_exc())
                job.status, job.error = "failed", str(e)
                job.note("Lỗi")
            job.finished_at = time.time()
            job.updated_at = job.finished_at
            self._persist(job)

    def _prefetch_worker(self) -> None:
        while True:
            entry: _QueueEntry | None = None
            with self._cond:
                for candidate in self._entries:
                    has_work = bool(candidate.prefetch_fn or candidate.prefetch_items)
                    if (
                        has_work
                        and not candidate.prefetched
                        and candidate.job.status == "queued"
                        and not candidate.job.cancel_requested
                    ):
                        candidate.prefetched = True
                        entry = candidate
                        break
                if entry is None:
                    self._cond.wait()
                    continue

            job = entry.job
            should_stop = lambda j=job: j.cancel_requested or j.status != "queued"  # noqa: E731
            try:
                if entry.prefetch_fn is not None:
                    entry.prefetch_fn(should_stop)
                elif entry.prefetch_items:
                    tts.prefetch_batch(entry.prefetch_items, should_stop=should_stop)
            except Exception as e:
                log.warning("Prefetch job %s gặp lỗi (bỏ qua): %s", job.id, e)


class JobManager:
    def __init__(self, db_path: Path | None = None, *, max_stored_jobs: int = MAX_STORED_JOBS) -> None:
        self.db_path = (db_path or DEFAULT_JOBS_DB).resolve()
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._max_stored_jobs = max(1, max_stored_jobs)
        self._db_lock = threading.RLock()
        self._conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._init_db()

        self.jobs: dict[int, Job] = {}
        self._retry_handlers: dict[str, RetryHandler] = {}
        self._load_recent_jobs()

        self.queues: dict[str, JobQueue] = {
            "crawl": JobQueue("crawl", on_persist=self._persist_job),
            "render": JobQueue("render", on_persist=self._persist_job, enable_prefetch=True),
            "assets": JobQueue("assets", on_persist=self._persist_job),
        }

    def _init_db(self) -> None:
        with self._db_lock:
            self._conn.execute("PRAGMA journal_mode=WAL")
            self._conn.executescript(_JOBS_SCHEMA)
            now = time.time()
            self._conn.execute(
                """UPDATE jobs
                   SET status = 'failed',
                       error = 'Interrupted by server restart',
                       message = 'Interrupted by server restart',
                       finished_at = ?,
                       updated_at = ?
                   WHERE status IN ('queued', 'running')""",
                (now, now),
            )
            self._prune_db_locked()
            self._conn.commit()

    def _prune_db_locked(self) -> None:
        row = self._conn.execute("SELECT COUNT(*) AS cnt FROM jobs").fetchone()
        total = int(row["cnt"] if row else 0)
        if total <= self._max_stored_jobs:
            return
        excess = total - self._max_stored_jobs
        self._conn.execute(
            """DELETE FROM jobs
               WHERE id IN (
                   SELECT id FROM jobs
                   WHERE status NOT IN ('queued', 'running')
                   ORDER BY id ASC
                   LIMIT ?
               )""",
            (excess,),
        )

    def _load_recent_jobs(self) -> None:
        with self._db_lock:
            rows = self._conn.execute(
                "SELECT * FROM jobs ORDER BY id DESC LIMIT ?",
                (self._max_stored_jobs,),
            ).fetchall()
        for r in reversed(rows):
            try:
                detail = json.loads(r["detail_json"] or "[]")
            except ValueError:
                detail = []
            try:
                logs = json.loads(r["logs_json"] or "[]")
            except ValueError:
                logs = []
            try:
                result = json.loads(r["result_json"]) if r["result_json"] is not None else None
            except ValueError:
                result = None
            try:
                retry_payload = (
                    json.loads(r["retry_payload_json"]) if r["retry_payload_json"] is not None else None
                )
            except ValueError:
                retry_payload = None
            job = Job(
                id=int(r["id"]),
                queue_name=r["queue_name"] or r["kind"],
                kind=r["kind"],
                title=r["title"],
                status=r["status"],
                progress=float(r["progress"] or 0.0),
                message=r["message"] or "",
                result=result,
                error=r["error"],
                detail=detail if isinstance(detail, list) else [],
                log=logs if isinstance(logs, list) else [],
                created_at=float(r["created_at"]),
                started_at=float(r["started_at"]) if r["started_at"] is not None else None,
                finished_at=float(r["finished_at"]) if r["finished_at"] is not None else None,
                updated_at=float(r["updated_at"]),
                retry_payload=retry_payload if isinstance(retry_payload, dict) else None,
            )
            self.jobs[job.id] = job

    def _insert_job(self, job: Job) -> int:
        with self._db_lock:
            cur = self._conn.execute(
                """INSERT INTO jobs (
                       queue_name, kind, title, status, progress, message,
                       detail_json, logs_json, result_json, error, retry_payload_json,
                       created_at, started_at, finished_at, updated_at
                   ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    job.queue_name,
                    job.kind,
                    job.title,
                    job.status,
                    job.progress,
                    job.message,
                    json.dumps(job.detail, ensure_ascii=False),
                    json.dumps(job.log[-MAX_LOG_LINES:], ensure_ascii=False),
                    json.dumps(job.result, ensure_ascii=False, default=str) if job.result is not None else None,
                    job.error,
                    json.dumps(job.retry_payload, ensure_ascii=False) if job.retry_payload is not None else None,
                    job.created_at,
                    job.started_at,
                    job.finished_at,
                    job.updated_at,
                ),
            )
            self._prune_db_locked()
            self._conn.commit()
            return int(cur.lastrowid)

    def _persist_job(self, job: Job) -> None:
        with self._db_lock:
            self._conn.execute(
                """UPDATE jobs SET
                       queue_name = ?,
                       kind = ?,
                       title = ?,
                       status = ?,
                       progress = ?,
                       message = ?,
                       detail_json = ?,
                       logs_json = ?,
                       result_json = ?,
                       error = ?,
                       retry_payload_json = ?,
                       started_at = ?,
                       finished_at = ?,
                       updated_at = ?
                   WHERE id = ?""",
                (
                    job.queue_name,
                    job.kind,
                    job.title,
                    job.status,
                    job.progress,
                    job.message,
                    json.dumps(job.detail, ensure_ascii=False),
                    json.dumps(job.log[-MAX_LOG_LINES:], ensure_ascii=False),
                    json.dumps(job.result, ensure_ascii=False, default=str) if job.result is not None else None,
                    job.error,
                    json.dumps(job.retry_payload, ensure_ascii=False) if job.retry_payload is not None else None,
                    job.started_at,
                    job.finished_at,
                    job.updated_at,
                    job.id,
                ),
            )
            self._conn.commit()

    def _queue_for(self, queue_name: str) -> JobQueue:
        if queue_name not in self.queues:
            self.queues[queue_name] = JobQueue(
                queue_name,
                on_persist=self._persist_job,
                enable_prefetch=(queue_name == "render"),
            )
        return self.queues[queue_name]

    def register_retry_handler(self, kind: str, handler: RetryHandler) -> None:
        """Register a factory callable that re-submits a job for `kind` from its retry_payload."""
        self._retry_handlers[kind] = handler

    def can_retry(self, job: Job) -> bool:
        return bool(
            job.status in ("failed", "error", "cancelled")
            and job.retry_payload is not None
            and job.kind in self._retry_handlers
        )

    def _serialize_job(self, job: Job) -> dict[str, Any]:
        data = asdict(job)
        data.pop("retry_payload", None)
        data["can_retry"] = self.can_retry(job)
        return data

    def submit(
        self,
        kind: str,
        title: str,
        fn: Callable[[ProgressFn], Any],
        detail: list[str] | None = None,
        *,
        queue_name: str | None = None,
        retry_payload: dict[str, Any] | None = None,
        prefetch_items: list[PrefetchItem] | None = None,
        prefetch_fn: PrefetchFn | None = None,
    ) -> Job:
        resolved_queue = queue_name or kind
        now = time.time()
        job = Job(
            id=0,
            kind=kind,
            title=title,
            detail=detail or [],
            created_at=now,
            updated_at=now,
            queue_name=resolved_queue,
            retry_payload=retry_payload,
        )
        job.id = self._insert_job(job)
        self.jobs[job.id] = job
        self._queue_for(resolved_queue).put(
            job,
            fn,
            prefetch_items=prefetch_items,
            prefetch_fn=prefetch_fn,
        )
        return job

    def retry(self, job_id: int) -> Job:
        job = self.jobs.get(job_id)
        if not job:
            raise KeyError(job_id)
        if job.status not in ("failed", "error", "cancelled"):
            raise ValueError("Chỉ có thể thử lại tác vụ đã lỗi hoặc đã hủy")
        if job.retry_payload is None:
            raise ValueError("Tác vụ này không có dữ liệu để thử lại")
        handler = self._retry_handlers.get(job.kind)
        if handler is None:
            raise ValueError(f"Loại tác vụ '{job.kind}' không hỗ trợ thử lại")
        return handler(job.retry_payload)

    def cancel(self, job_id: int) -> bool:
        job = self.jobs.get(job_id)
        if not job or job.status not in ("queued", "running"):
            return False
        job.cancel_requested = True
        if job.status == "queued":
            job.status, job.finished_at = "cancelled", time.time()
            job.note("Đã hủy khi đang chờ")
        else:
            job.note("Đang dừng... (dừng sau bước hiện tại)")
        self._persist_job(job)
        return True

    def clear_finished(self) -> int:
        done_ids = [
            jid for jid, job in self.jobs.items()
            if job.status in _FINISHED_STATUSES
        ]
        for jid in done_ids:
            self.jobs.pop(jid, None)
        if done_ids:
            placeholders = ",".join("?" for _ in done_ids)
            with self._db_lock:
                self._conn.execute(f"DELETE FROM jobs WHERE id IN ({placeholders})", done_ids)
                self._conn.commit()
        return len(done_ids)

    def list(self) -> list[dict]:
        return [self._serialize_job(j) for j in sorted(self.jobs.values(), key=lambda j: -j.id)][:30]

    def get(self, job_id: int) -> dict | None:
        job = self.jobs.get(job_id)
        return self._serialize_job(job) if job else None

    def close(self) -> None:
        with self._db_lock:
            self._conn.close()
