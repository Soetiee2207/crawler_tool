"""FastAPI router for the isolated Threads pipeline."""

from __future__ import annotations

import asyncio
import io
import json
import logging
import os
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path
from typing import Callable, Literal

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field, field_validator

from core import cards, sanitizer, tts
from core.jobs import JobManager
from core.spec import Segment, rebase_data_path
from . import director, keywords, pipeline, script_builder, spec_adapter
from .storage import Store

log = logging.getLogger(__name__)


class CrawlRequest(BaseModel):
    keywords: list[str] = []
    urls: list[str] = []
    users: list[str] = []
    limit: int = Field(20, ge=1, le=200)
    replies: int = Field(25, ge=0, le=100)
    branches: int = Field(3, ge=1, le=20)
    expand_pages: int = Field(60, ge=0, le=500)
    min_likes: int = Field(0, ge=0)
    min_replies: int = Field(1, ge=0)
    max_age_days: int = Field(30, ge=0)
    tabs: Literal["both", "top", "recent"] = "both"
    clean: bool = True
    media: bool = True
    refresh_replies: bool = True
    show_browser: bool = False


class ScriptItem(BaseModel):
    code: str
    reply_codes: list[str] = []


class ScheduleRequest(BaseModel):
    publish_at: str | None = None

    @field_validator("publish_at")
    @classmethod
    def _check(cls, v: str | None) -> str | None:
        return datetime.fromisoformat(v).strftime("%Y-%m-%dT%H:%M") if v else None


class ScriptRequest(BaseModel):
    items: list[ScriptItem]
    max_lines: int = Field(5, ge=2, le=20)
    with_image: bool = True


class TtsRequest(BaseModel):
    text: str
    voice: str | None = None
    precision: Literal["fp32", "int8"] = "fp32"
    normalize: bool = False


class StarRequest(BaseModel):
    starred: bool


class BulkPostsRequest(BaseModel):
    codes: list[str] = Field(default_factory=list)


class BulkStarRequest(BaseModel):
    codes: list[str] = Field(default_factory=list)
    starred: bool = True


class SourceRequest(BaseModel):
    username: str


class CardRequest(BaseModel):
    segment: Segment
    theme: Literal["light", "dark"] = "light"


def png_response(img) -> Response:
    buf = io.BytesIO()
    img.save(buf, "PNG")
    return Response(buf.getvalue(), media_type="image/png", headers={"Cache-Control": "max-age=3600"})


def media_url(path: str | None, data_dir: Path) -> str | None:
    if not path:
        return None
    rebased = rebase_data_path(path, data_dir)
    if not rebased:
        return None
    try:
        return "/files/" + Path(rebased).resolve().relative_to(data_dir.resolve()).as_posix()
    except ValueError:
        return None


def create_router(
    data_dir: Path,
    profile: Path,
    jobs: JobManager,
    store: Store,
    started_stamp: float,
    code_stamp_fn: Callable[[], float],
) -> APIRouter:
    router = APIRouter()
    data_dir = data_dir.resolve()

    def with_urls(p: dict) -> dict:
        p["avatar_src"] = media_url(p.get("avatar_path"), data_dir)
        for m in p["media"]:
            m["src"] = media_url(m.get("path"), data_dir)
            if m.get("thumb_path"):
                m["thumb_src"] = media_url(m.get("thumb_path"), data_dir)
        return p

    @router.post("/api/crawl")
    def start_crawl(req: CrawlRequest):
        from .quality import QualityFilter

        targets = [pipeline.CrawlTarget(k.strip()) for k in req.keywords if k.strip()]
        bad = []
        for u in filter(str.strip, req.urls):
            if pipeline.parse_post_url(u):
                targets.append(pipeline.CrawlTarget(u.strip(), "post"))
            else:
                bad.append(u.strip())
        for u in filter(str.strip, req.users):
            if name := pipeline.parse_username(u):
                targets.append(pipeline.CrawlTarget(name, "user"))
            else:
                bad.append(u.strip())
        if bad:
            raise HTTPException(400, "Không hiểu: " + ", ".join(bad[:3]))
        if not targets:
            raise HTTPException(400, "Nhập ít nhất một từ khóa, link bài hoặc tài khoản")
        quality = QualityFilter(
            max_age_days=req.max_age_days, min_likes=req.min_likes, min_replies=req.min_replies,
            min_chars=QualityFilter.min_chars if req.clean else 0, skip_ads=req.clean,
        )
        opts = pipeline.CrawlOptions(
            limit=req.limit, replies=req.replies, branches=req.branches, expand_pages=req.expand_pages, tabs=req.tabs,
            quality=quality, media=req.media, refresh_replies=req.refresh_replies, headless=not req.show_browser,
            profile=profile,
        )

        def run(progress):
            job_store = Store(data_dir)
            try:
                stats = asyncio.run(pipeline.crawl(job_store, targets, opts, progress))
            finally:
                job_store.close()
            return {"posts": stats.posts, "replies": stats.replies, "errors": stats.errors,
                    "skipped": dict(stats.skipped.most_common())}

        def short(t: pipeline.CrawlTarget) -> str:
            return f"🔗 {pipeline.parse_post_url(t.query)[1]}" if t.kind == "post" else t.label

        title = ", ".join(short(t) for t in targets[:3]) + (f" +{len(targets) - 3}" if len(targets) > 3 else "")
        kinds = {"search": "🔎", "post": "🔗", "user": "👤"}
        detail = [f"{kinds[t.kind]} {t.query if t.kind == 'post' else t.label}" for t in targets]
        detail.append(
            f"⚙️ {req.limit} bài/mục, {req.replies} bình luận/bài, {req.branches} nhánh (≤{req.expand_pages} trang mở thêm), "
            f"trong {req.max_age_days or '∞'} ngày, ≥{req.min_likes} like, ≥{req.min_replies} bình luận, tab {req.tabs}"
            + (", lọc rác" if req.clean else "")
        )
        return jobs.submit("crawl", f"Crawl: {title}", run, detail)

    @router.get("/api/keywords")
    def keyword_suggestions():
        return keywords.suggestions(store)

    @router.get("/api/sources")
    def sources():
        return {"sources": store.list_sources(), "suggested": store.suggest_sources()}

    @router.post("/api/sources")
    def add_source(req: SourceRequest):
        name = pipeline.parse_username(req.username)
        if not name:
            raise HTTPException(400, f"Tên tài khoản không hợp lệ: {req.username}")
        store.add_source(name)
        return {"ok": True, "username": name}

    @router.delete("/api/sources/{username}")
    def remove_source(username: str):
        store.remove_source(username)
        return {"ok": True}

    @router.get("/api/queries")
    def queries():
        return store.list_queries()

    @router.get("/api/posts")
    def posts(
        query: str | None = None, q: str | None = None,
        sort: str = "likes", limit: int = 30, offset: int = 0, starred: bool = False,
    ):
        items, total = store.list_posts(query, q, sort, limit, offset, starred)
        return {"items": [with_urls(p) for p in items], "total": total, "starred": store.count_starred()}

    @router.delete("/api/posts")
    def delete_unstarred_posts():
        return {"ok": True, "deleted": store.delete_unstarred()}

    @router.post("/api/posts/bulk-delete")
    def bulk_delete_posts(req: BulkPostsRequest):
        return {"ok": True, "deleted": store.delete_posts(req.codes)}

    @router.post("/api/posts/bulk-star")
    def bulk_star_posts(req: BulkStarRequest):
        updated = store.bulk_set_starred(req.codes, req.starred)
        return {"ok": True, "updated": updated, "starred": store.count_starred()}

    @router.put("/api/posts/{code}/star")
    def star_post(code: str, req: StarRequest):
        store.set_starred(code, req.starred)
        return {"ok": True, "starred": store.count_starred()}

    @router.get("/api/posts/{code}")
    def post(code: str):
        p = store.get_post(code)
        if not p:
            raise HTTPException(404, "Không tìm thấy bài")
        with_urls(p)
        for r in p["replies"]:
            with_urls(r)
        return p

    @router.delete("/api/posts/{code}")
    def delete_post(code: str):
        store.delete_post(code)
        return {"ok": True}

    @router.post("/api/ai/direct")
    async def ai_direct(req: director.DirectRequest):
        post_data = None
        if req.post_code:
            post_data = store.get_post(req.post_code)
            if not post_data:
                raise HTTPException(404, f"Không tìm thấy bài {req.post_code}")
            with_urls(post_data)
            for r in post_data["replies"]:
                with_urls(r)
        try:
            result = await asyncio.to_thread(director.direct_script, req, post_data)
        except ValueError as e:
            raise HTTPException(400, str(e))
        except Exception as e:
            log.exception("AI Director lỗi")
            raise HTTPException(500, str(e))

        proj = result["project"]
        store.save_project(proj["id"], proj)
        return result

    @router.post("/api/ai/check-pacing")
    def ai_check_pacing(req: director.PacingCheckRequest):
        items = []
        for idx, seg in enumerate(req.segments, start=1):
            text = seg.read_text.strip()
            audio_dur = 0.0
            url = None
            if text:
                wav = tts.synthesize(text, seg.voice or req.voice, req.precision)
                audio_dur = tts.duration_of(wav)
                url = f"/tts/{wav.name}"
            effective = round(audio_dur / req.speed, 2) if audio_dur else 0.0
            style: Literal["post", "comment"] = "post" if seg.kind == "post" else "comment"
            lines = sanitizer.count_card_lines(seg.display_text, style)
            diff = sanitizer.display_vs_tts_diff(seg.display_text, seg.read_text)
            items.append({
                "seg_id": seg.id,
                "index": idx,
                "url": url,
                "audio_duration": round(audio_dur, 2),
                "effective_duration": effective,
                "too_long": effective > sanitizer.MAX_SCENE_TTS_SEC,
                "lines": lines,
                "too_many_lines": lines > 5,
                "text_diff_ratio": diff,
                "text_mismatch": diff > sanitizer.TEXT_MISMATCH_THRESHOLD,
            })
        return {"items": items}

    @router.post("/api/ai/sync-tts")
    def ai_sync_tts(req: dict):
        display_text = str(req.get("display_text") or "")
        return {"read_text": tts.normalize_for_speech(sanitizer.sanitize_display_text(display_text))}

    @router.post("/api/ai/split-segment")
    def ai_split_segment(req: director.SplitSegmentRequest):
        parts = sanitizer.split_segment_by_duration(req.segment, req.audio_duration, req.speed)
        if len(parts) == 1:
            parts = sanitizer.split_long_segment(req.segment, max_lines=5)
        return {"segments": [p.model_dump() for p in parts]}

    @router.post("/api/tts")
    def synthesize(req: TtsRequest):
        text = tts.normalize_for_speech(req.text) if req.normalize else req.text.strip()
        if not text:
            raise HTTPException(400, "Lời đọc trống")
        wav = tts.synthesize(text, req.voice, req.precision)
        return {"url": f"/tts/{wav.name}", "duration": tts.duration_of(wav)}

    @router.post("/api/script")
    def script(req: ScriptRequest):
        segments = []
        for item in req.items:
            p = store.get_post(item.code)
            if not p:
                raise HTTPException(404, f"Không tìm thấy bài {item.code}")
            segments += script_builder.build_script(p, item.reply_codes, req.max_lines, req.with_image)
        return segments

    @router.post("/api/card")
    def card(req: CardRequest):
        from core.timeline import card_image

        return png_response(card_image(req.segment, req.theme, scaled=False, data_root=data_dir))

    @router.get("/api/text-image")
    def text_image(text: str):
        return png_response(cards.render_title(text))

    @router.post("/api/preflight")
    async def preflight(project: spec_adapter.Project):
        if not project.segments:
            raise HTTPException(400, "Timeline chưa có thẻ nào")
        try:
            return await asyncio.to_thread(spec_adapter.preflight_project, project, data_root=data_dir)
        except Exception as e:
            log.exception("Preflight lỗi")
            raise HTTPException(500, str(e))

    @router.post("/api/preview-render")
    async def preview_render(project: spec_adapter.Project):
        if not project.segments:
            raise HTTPException(400, "Timeline chưa có thẻ nào")
        try:
            out_path, duration = await asyncio.to_thread(spec_adapter.render_preview, project, data_root=data_dir)
        except Exception as e:
            log.exception("Preview render lỗi")
            raise HTTPException(500, str(e))
        return {"url": f"/preview/{out_path.name}?v={int(time.time())}", "duration": duration}

    def _submit_render_job(project: spec_adapter.Project):
        def run(progress):
            job_store = Store(data_dir)
            try:
                result = spec_adapter.render(job_store, project, progress)
                if project.id:
                    job_store.finish_project(project.id, result["id"])
                return result | {"project_id": project.id}
            finally:
                job_store.close()

        label = project.name.strip() or project.segments[0].display_text[:40]
        detail = [f"🎬 {len(project.segments)} thẻ, {len(project.memes)} meme"]
        prefetch_items = [
            (seg.read_text.strip(), seg.voice or project.voice, project.precision)
            for seg in project.segments
            if seg.read_text.strip()
        ]
        retry_payload = {"project": project.model_dump(mode="json")}
        return jobs.submit(
            "threads_render",
            f"Video: {label}",
            run,
            detail,
            queue_name="render",
            retry_payload=retry_payload,
            prefetch_items=prefetch_items,
        )

    jobs.register_retry_handler(
        "threads_render",
        lambda payload: _submit_render_job(spec_adapter.Project.model_validate(payload["project"])),
    )

    @router.post("/api/render")
    def start_render(project: spec_adapter.Project):
        if not project.segments:
            raise HTTPException(400, "Timeline chưa có thẻ nào")
        if code_stamp_fn() > started_stamp:
            raise HTTPException(
                409,
                "Code đã được cập nhật nhưng server chưa khởi động lại, video xuất ra sẽ khác "
                "bản đang chỉnh. Hãy tắt rồi chạy lại `threads-crawler web`, sau đó bấm Xuất video.",
            )
        job = _submit_render_job(project)
        return jobs.get(job.id)

    @router.get("/api/projects")
    def projects():
        return store.list_projects()

    @router.get("/api/projects/{project_id}")
    def get_project(project_id: str):
        p = store.get_project(project_id)
        if p is None:
            raise HTTPException(404, "Không tìm thấy dự án (có thể đã xuất video hoặc bị xóa)")
        return p

    @router.post("/api/projects/{project_id}")
    async def save_project(project_id: str, request: Request):
        try:
            data = json.loads(await request.body())
        except ValueError:
            raise HTTPException(400, "Dữ liệu dự án không hợp lệ")
        if not isinstance(data, dict):
            raise HTTPException(400, "Dữ liệu dự án không hợp lệ")
        return {"saved": store.save_project(project_id, data)}

    @router.delete("/api/projects/{project_id}")
    def delete_project(project_id: str):
        store.delete_project(project_id)
        return {"ok": True}

    @router.get("/api/videos")
    def videos():
        items = store.list_videos()
        for v in items:
            v["url"] = media_url(v["path"], data_dir)
            v["thumb_url"] = media_url(v["thumb_path"], data_dir)
            v["folder"] = str(Path(v["path"]).parent)
        return items

    @router.patch("/api/videos/{video_id}")
    def reschedule_video(video_id: int, req: ScheduleRequest):
        try:
            store.reschedule_video(video_id, req.publish_at)
        except KeyError:
            raise HTTPException(404, "Không tìm thấy video")
        return {"ok": True}

    @router.post("/api/videos/{video_id}/open")
    def open_video_folder(video_id: int):
        v = next((x for x in store.list_videos() if x["id"] == video_id), None)
        if not v:
            raise HTTPException(404, "Không tìm thấy video")
        folder = str(Path(v["path"]).parent)
        try:
            if os.name == "nt":
                os.startfile(folder)
            else:
                opener = "open" if sys.platform == "darwin" else "xdg-open"
                subprocess.Popen([opener, folder], start_new_session=True,
                                 stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except OSError as e:
            raise HTTPException(500, f"Không mở được thư mục: {e}")
        return {"ok": True}

    @router.delete("/api/videos/{video_id}")
    def delete_video(video_id: int):
        store.delete_video(video_id)
        return {"ok": True}

    return router
