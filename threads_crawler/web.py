"""FastAPI host shell mounting shared asset endpoints + isolated Threads & Affiliate routers."""

from __future__ import annotations

import asyncio
import logging
import os
import threading
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles

from pydantic import BaseModel, Field

from core import PROJECT_ROOT, catalog, cleanup, config, media, prompt_library, renderer, tts
from core.jobs import JobManager
from pipelines.threads import prompts as _threads_prompts  # noqa: F401
from pipelines.threads.crawler import DEFAULT_PROFILE_DIR
from pipelines.threads.paths import resolve_data_dir
from pipelines.threads.router import create_router as create_threads_router
from pipelines.threads.storage import Store

log = logging.getLogger(__name__)
FRONTEND_DIST_DIR = PROJECT_ROOT / "frontend" / "dist"
PACKAGE_DIR = Path(__file__).parent
UPLOAD_CATEGORY = "video_của_tôi"
MAX_UPLOAD_BYTES = 1024**3


class NoCacheStaticFiles(StaticFiles):
    """Giao diện luôn được kiểm tra lại (ETag) để sửa code xong tải lại là thấy."""

    def file_response(self, *args, **kwargs):
        resp = super().file_response(*args, **kwargs)
        resp.headers["Cache-Control"] = "no-cache"
        return resp


class _PromptTemplateUpdateBody(BaseModel):
    content: str
    name: str | None = None
    description: str | None = None


class _PromptTemplateCreateBody(BaseModel):
    scope: str
    stage: prompt_library.TemplateStage = "pass1"
    name: str
    content: str
    description: str = ""
    placeholders: list[str] | None = None
    template_id: str | None = None


def code_stamp() -> float:
    """Lần sửa code Python gần nhất."""
    stamps = [f.stat().st_mtime for f in PACKAGE_DIR.glob("*.py")]
    for sub in (PROJECT_ROOT / "core", PROJECT_ROOT / "pipelines"):
        if sub.exists():
            stamps.extend(f.stat().st_mtime for f in sub.rglob("*.py"))
    return max(stamps) if stamps else 0.0


def create_app(data_dir: Path | None = None, profile: Path = DEFAULT_PROFILE_DIR, warm_cache: bool = True) -> FastAPI:
    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        if os.name == "nt":
            loop = asyncio.get_running_loop()
            prev_handler = loop.get_exception_handler()

            def _ignore_win_reset(loop_, context):
                exc = context.get("exception")
                if isinstance(exc, ConnectionResetError) and getattr(exc, "winerror", None) == 10054:
                    return
                if prev_handler:
                    prev_handler(loop_, context)
                else:
                    loop_.default_exception_handler(context)

            loop.set_exception_handler(_ignore_win_reset)
        yield

    app = FastAPI(title="Threads → TikTok", lifespan=lifespan)
    jobs = JobManager()
    resolved_data = resolve_data_dir(data_dir).resolve()
    store = Store(resolved_data)
    started_stamp = code_stamp()

    # ── Shared Media / Catalog / Config / Jobs / Storage ────────────────────

    @app.get("/api/materials")
    def materials():
        items = media.list_materials()
        for m in items["memes"]:
            src = media.safe_material(m["path"], "memes")
            info = media.probe(src)
            m |= {
                "key": media.detect_key_color(src),
                "width": info["width"],
                "height": info["height"],
                "has_audio": info["has_audio"],
            }
        return items

    @app.post("/api/materials/upload")
    async def upload_clip(request: Request, name: str, kind: str = "memes", category: str = ""):
        if kind not in media.KINDS:
            raise HTTPException(400, f"Loại tài nguyên không hợp lệ: {kind}")
        folder, exts = media.KINDS[kind]
        src = Path(name).name
        suffix = Path(src).suffix.lower()
        if suffix not in exts:
            allowed = ", ".join(sorted(exts))
            raise HTTPException(400, f"Chỉ nhận định dạng: {allowed}")
        clean_cat = Path(category).name.strip() if category.strip() else ""
        if not clean_cat and kind == "memes":
            clean_cat = UPLOAD_CATEGORY
        dest_dir = media.MATERIALS_DIR / folder / clean_cat if clean_cat else media.MATERIALS_DIR / folder
        dest_dir.mkdir(parents=True, exist_ok=True)
        dest = dest_dir / src
        n = 1
        while dest.exists():
            dest = dest_dir / f"{Path(src).stem}_{n}{suffix}"
            n += 1
        size = 0
        try:
            with dest.open("wb") as f:
                async for chunk in request.stream():
                    size += len(chunk)
                    if size > MAX_UPLOAD_BYTES:
                        raise HTTPException(413, "File quá lớn (tối đa 1GB)")
                    f.write(chunk)
            await asyncio.to_thread(media.probe, dest)
        except HTTPException:
            dest.unlink(missing_ok=True)
            raise
        except RuntimeError:
            dest.unlink(missing_ok=True)
            raise HTTPException(400, "Không đọc được file media")
        if kind != "backgrounds":
            await asyncio.to_thread(catalog.scan_and_merge_catalog)
        return {"path": dest.relative_to(media.MATERIALS_DIR / folder).as_posix(), "kind": kind}

    @app.delete("/api/materials/{kind}/{path:path}")
    def delete_material(kind: str, path: str):
        if kind not in media.KINDS:
            raise HTTPException(400, f"Loại tài nguyên không hợp lệ: {kind}")
        try:
            src = media.safe_material(path, kind)
        except (FileNotFoundError, KeyError, ValueError):
            raise HTTPException(404, "Không tìm thấy file tài nguyên")
        src.unlink(missing_ok=True)
        if kind != "backgrounds":
            catalog.scan_and_merge_catalog()
        return {"ok": True, "path": path}

    @app.get("/api/materials/thumb/{kind}/{path:path}")
    def material_thumb(kind: str, path: str):
        try:
            src = media.safe_material(path, kind)
        except (FileNotFoundError, KeyError):
            raise HTTPException(404)
        thumb = media.meme_thumb(src) if kind == "memes" else media.background_thumb(src)
        return FileResponse(thumb)

    @app.get("/api/materials/file/{kind}/{path:path}")
    def material_file(kind: str, path: str):
        try:
            src = media.safe_material(path, kind)
        except (FileNotFoundError, KeyError):
            raise HTTPException(404)
        if kind == "music":
            return FileResponse(media.normalized_music(src), media_type="audio/mp4")
        return FileResponse(src)

    @app.get("/api/config")
    def get_app_config():
        cfg = config.load_config()
        return cfg.model_dump() | {
            "nvenc_available": renderer.nvenc_available(),
            "resolved_default_voice": tts.get_default_voice(),
        }

    @app.put("/api/config")
    def update_app_config(req: config.AppConfig):
        voice_id = req.default_voice.strip()
        if voice_id:
            valid_ids = tts.available_voice_ids()
            if valid_ids and voice_id not in valid_ids:
                raise HTTPException(400, f"Giọng đọc không tồn tại: {voice_id}")
        cfg = config.save_config(req.model_copy(update={"default_voice": voice_id}))
        return cfg.model_dump() | {
            "nvenc_available": renderer.nvenc_available(),
            "resolved_default_voice": tts.get_default_voice(),
        }

    @app.get("/api/storage/stats")
    def get_storage_stats():
        return cleanup.storage_stats(resolved_data)

    @app.post("/api/storage/clean-cache")
    def run_clean_cache():
        return cleanup.clean_temp_cache()

    @app.post("/api/shutdown")
    def shutdown_server():
        threading.Timer(0.25, lambda: os._exit(0)).start()
        return {"ok": True}

    @app.get("/api/voices")
    def voices():
        return tts.list_voices()

    @app.get("/api/catalog")
    def get_catalog():
        return catalog.load_catalog().model_dump()

    @app.put("/api/catalog")
    def update_catalog(req: catalog.AssetCatalog):
        return catalog.save_catalog(req).model_dump()

    @app.post("/api/catalog/rescan")
    def rescan_catalog():
        return catalog.scan_and_merge_catalog().model_dump()

    # ── Prompt Library (Kho kịch bản AI) ─────────────────────────────────────

    @app.get("/api/prompt-templates")
    def list_prompt_templates(scope: str | None = None, stage: prompt_library.TemplateStage | None = None):
        return [t.model_dump() for t in prompt_library.list_templates(scope=scope, stage=stage)]

    @app.get("/api/prompt-templates/{template_id}")
    def get_prompt_template(template_id: str):
        try:
            return prompt_library.get_template(template_id).model_dump()
        except KeyError as e:
            raise HTTPException(404, str(e))

    @app.put("/api/prompt-templates/{template_id}")
    def update_prompt_template(template_id: str, body: _PromptTemplateUpdateBody):
        try:
            return prompt_library.update_template(
                template_id,
                content=body.content,
                name=body.name,
                description=body.description,
            ).model_dump()
        except KeyError as e:
            raise HTTPException(404, str(e))
        except ValueError as e:
            raise HTTPException(400, str(e))

    @app.post("/api/prompt-templates")
    def create_prompt_template(body: _PromptTemplateCreateBody):
        try:
            return prompt_library.create_template(
                scope=body.scope,
                stage=body.stage,
                name=body.name,
                content=body.content,
                description=body.description,
                placeholders=body.placeholders,
                template_id=body.template_id,
            ).model_dump()
        except ValueError as e:
            raise HTTPException(400, str(e))

    @app.post("/api/prompt-templates/{template_id}/reset")
    def reset_prompt_template(template_id: str):
        try:
            return prompt_library.reset_template(template_id).model_dump()
        except KeyError as e:
            raise HTTPException(404, str(e))

    @app.delete("/api/prompt-templates/{template_id}")
    def delete_prompt_template(template_id: str):
        try:
            prompt_library.delete_template(template_id)
            return {"ok": True, "id": template_id}
        except KeyError as e:
            raise HTTPException(404, str(e))
        except ValueError as e:
            raise HTTPException(400, str(e))

    @app.post("/api/assets/crawl/memescreens")
    def start_crawl_memescreens(req: dict):
        from core.asset_crawlers.memescreens import MemeScreensCrawlOptions, crawl_memescreens

        opts = MemeScreensCrawlOptions.model_validate(req)
        label = f"Meme ({opts.category or opts.sort})"
        detail = [
            f"sort={opts.sort}, category={opts.category or 'all'}, q={opts.query or '-'}",
            f"limit={opts.limit}, max_duration={opts.max_duration}s, ai_tag={opts.auto_tag_ai}",
        ]
        return jobs.submit("assets", f"Crawl {label}", lambda p: crawl_memescreens(opts, on_progress=p), detail)

    @app.post("/api/assets/crawl/audibleatlas")
    def start_crawl_audibleatlas(req: dict):
        from core.asset_crawlers.audibleatlas import AudibleAtlasCrawlOptions, crawl_audibleatlas

        opts = AudibleAtlasCrawlOptions.model_validate(req)
        label = f"SFX ({opts.country}/{opts.view})"
        detail = [
            f"country={opts.country}, view={opts.view}, q={opts.query or '-'}",
            f"limit={opts.limit}, max_duration={opts.max_duration}s, filter={opts.sfx_category_filter}, ai_tag={opts.auto_tag_ai}",
        ]
        return jobs.submit("assets", f"Crawl {label}", lambda p: crawl_audibleatlas(opts, on_progress=p), detail)

    @app.get("/api/jobs")
    def list_jobs():
        return jobs.list()

    @app.delete("/api/jobs/finished")
    def clear_finished_jobs():
        return {"ok": True, "removed": jobs.clear_finished()}

    @app.post("/api/jobs/{job_id}/cancel")
    def cancel_job(job_id: int):
        if not jobs.cancel(job_id):
            raise HTTPException(400, "Tác vụ đã xong hoặc không tồn tại")
        return {"ok": True}

    @app.post("/api/jobs/{job_id}/retry")
    def retry_job(job_id: int):
        try:
            new_job = jobs.retry(job_id)
        except KeyError:
            raise HTTPException(404, "Không tìm thấy tác vụ")
        except ValueError as e:
            raise HTTPException(400, str(e))
        return jobs.get(new_job.id)

    @app.get("/api/jobs/{job_id}")
    def get_job(job_id: int):
        job = jobs.get(job_id)
        if not job:
            raise HTTPException(404)
        return job

    # ── Isolated Vertical Routers ────────────────────────────────────────────
    app.include_router(create_threads_router(resolved_data, profile, jobs, store, started_stamp, code_stamp))

    try:
        from pipelines.affiliate.fusion_director import prompts as _affiliate_prompts  # noqa: F401
        from pipelines.affiliate.paths import WORKSPACE_DIR as AFF_WORKSPACE_DIR
        from pipelines.affiliate.router import create_router as create_affiliate_router

        AFF_WORKSPACE_DIR.mkdir(parents=True, exist_ok=True)
        app.include_router(create_affiliate_router(jobs=jobs))
        app.mount("/affiliate-files", StaticFiles(directory=AFF_WORKSPACE_DIR), name="affiliate_files")
    except ImportError:
        pass
    except Exception:
        log.exception("Không nạp được module affiliate (Threads vẫn hoạt động bình thường)")

    def warm_music() -> None:
        for m in media.list_materials()["music"]:
            try:
                media.normalized_music(media.safe_material(m["path"], "music"))
            except (RuntimeError, FileNotFoundError) as e:
                log.warning("Không chuẩn hóa được nhạc %s: %s", m["path"], e)

    if warm_cache:
        threading.Thread(target=warm_music, name="warm-music", daemon=True).start()

    tts.CACHE_DIR.mkdir(parents=True, exist_ok=True)
    renderer.PREVIEW_DIR.mkdir(parents=True, exist_ok=True)
    app.mount("/tts", StaticFiles(directory=tts.CACHE_DIR), name="tts")
    app.mount("/preview", StaticFiles(directory=renderer.PREVIEW_DIR), name="preview")
    app.mount("/files", StaticFiles(directory=resolved_data), name="files")
    if (FRONTEND_DIST_DIR / "index.html").exists():
        app.mount("/", NoCacheStaticFiles(directory=FRONTEND_DIST_DIR, html=True), name="static")
    else:
        @app.get("/{full_path:path}")
        def _missing_frontend(full_path: str):
            return HTMLResponse(
                "<!doctype html><meta charset='utf-8'><title>Threads Studio</title>"
                "<div style='font-family:system-ui;max-width:520px;margin:80px auto;line-height:1.6'>"
                "<h2>Chưa build giao diện Frontend</h2>"
                "<p>Hãy chạy lệnh sau trong thư mục dự án rồi tải lại trang:</p>"
                "<pre style='background:#f4f4f5;padding:12px;border-radius:8px'>cd frontend &amp;&amp; npm run build</pre>"
                "</div>",
                status_code=503,
            )
    return app


def serve(data_dir: Path, profile: Path, host: str, port: int) -> None:
    import uvicorn

    data_dir.mkdir(parents=True, exist_ok=True)
    cleanup.auto_cleanup()
    print(f"Mở trình duyệt: http://{host}:{port}")
    uvicorn.run(create_app(data_dir, profile), host=host, port=port, log_level="warning")
