"""FastAPI router for the isolated Affiliate pipeline (/api/affiliate/*)."""

from __future__ import annotations

import asyncio
import json
import logging
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field

from core.director_presets import (
    DEFAULT_STORY_STYLE,
    DEFAULT_TARGET_DURATION,
    StoryStyle,
    TargetDuration,
)
from core.jobs import JobManager
from core.spec import CardLayoutPreset
from .fusion_director import (
    AffiliateScriptDraft,
    check_risky_claims,
    generate_fusion_draft,
    load_draft,
    save_draft,
    summarize_draft,
)
from .ingest import (
    ExtensionImportPayload,
    ManualIngestRequest,
    ReceiverIngestPayload,
    build_bookmarklet_snippet,
    import_from_extension,
    ingest_from_receiver,
    ingest_manual,
    load_product_source,
    save_product_source,
)
from .media_vault import (
    DownloadFailedError,
    DuplicateVideoError,
    NoApprovedBrollError,
    YtDlpNotInstalledError,
    approve_video,
    download_reference_video,
    download_selected_review_media,
    generate_dm_template,
    import_review_media_batch,
    import_self_shot,
    load_manifest,
    mark_contacted,
    reject_video,
    set_selected_for_render,
    update_trim_ranges,
)
from .paths import WORKSPACE_DIR, get_product_paths, safe_product_id
from .review import PriceNotConfirmedError, preflight_affiliate, preview_affiliate, render_affiliate
from .store import AffiliateStore

log = logging.getLogger(__name__)


class ProductCreateRequest(BaseModel):
    product_id: str
    name: str
    confirmed_price_today: str = ""


class PriceConfirmRequest(BaseModel):
    confirmed_price_today: str


class VaultDownloadRequest(BaseModel):
    url: str


class VaultApproveRequest(BaseModel):
    permission_note: str = ""
    trim_ranges: list[tuple[float, float]] = Field(default_factory=list)


class VaultRejectRequest(BaseModel):
    reason: str = ""


class VaultTrimRequest(BaseModel):
    trim_ranges: list[tuple[float, float]]


class ReviewMediaDownloadRequest(BaseModel):
    media_ids: list[str] = Field(min_length=1, max_length=60)
    select_as_broll: bool = True
    permission_noted: bool = False


class ReviewMediaPatchRequest(BaseModel):
    selected_as_broll: bool | None = None
    permission_noted: bool | None = None


class ReviewMediaImportItem(BaseModel):
    review_id: str = ""
    media_url: str
    media_type: Literal["video", "image"] = "image"
    reviewer_handle: str = ""
    reviewer_name: str = ""
    review_text: str = ""
    rating: int | None = None


class ReviewMediaImportRequest(BaseModel):
    items: list[ReviewMediaImportItem] = Field(min_length=1, max_length=40)


class VaultSelectRequest(BaseModel):
    selected: bool


class AffiliateDirectRequest(BaseModel):
    extra_instruction: str = ""
    target_duration: TargetDuration = DEFAULT_TARGET_DURATION
    story_style: StoryStyle = DEFAULT_STORY_STYLE
    two_pass_polish: bool = True
    template_id: str | None = None


class AffiliateRenderRequest(BaseModel):
    card_layout_preset: CardLayoutPreset = "visual_subtitle"
    voice: str | None = None


def _vault_item_dict(item, product_id: str) -> dict:
    d = item.model_dump()
    d["file_url"] = f"/affiliate-files/products/{product_id}/media/{item.file_rel_path}"
    d["thumb_url"] = (
        f"/affiliate-files/products/{product_id}/media/{item.thumb_rel_path}"
        if item.thumb_rel_path
        else None
    )
    d["proof_url"] = (
        f"/affiliate-files/products/{product_id}/media/{item.permission_proof_path}"
        if item.permission_proof_path
        else None
    )
    return d


def create_router(jobs: JobManager | None = None, base_dir: Path | None = None) -> APIRouter:
    router = APIRouter(prefix="/api/affiliate")
    root_dir = (base_dir or WORKSPACE_DIR).resolve()
    store = AffiliateStore(root_dir / "affiliate.db")
    job_mgr = jobs or JobManager()

    # ── Products ─────────────────────────────────────────────────────────────

    @router.options("/products")
    def list_products_preflight():
        return Response(
            status_code=204,
            headers={
                "Access-Control-Allow-Origin": "*",
                "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
                "Access-Control-Allow-Headers": "Content-Type",
            },
        )

    @router.get("/products")
    def list_products():
        items = store.list_products()
        for p in items:
            paths = get_product_paths(p["product_id"], base_dir=base_dir)
            manifest = load_manifest(paths.manifest_json, p["product_id"])
            p["vault_pending"] = sum(1 for x in manifest.items if x.status in ("pending", "contacted"))
            p["vault_approved"] = sum(1 for x in manifest.items if x.status in ("approved", "self_shot"))
        return JSONResponse(content=items, headers={"Access-Control-Allow-Origin": "*"})

    @router.post("/products")
    def create_product(req: ProductCreateRequest):
        pid = safe_product_id(req.product_id)
        get_product_paths(pid, base_dir=base_dir).ensure_dirs()
        return store.upsert_product(pid, req.name.strip() or pid, confirmed_price_today=req.confirmed_price_today)

    @router.get("/products/{product_id}")
    def get_product(product_id: str):
        pid = safe_product_id(product_id)
        prod = store.get_product(pid)
        if not prod:
            raise HTTPException(404, "Không tìm thấy sản phẩm")
        src = load_product_source(pid, base_dir=base_dir)
        draft = load_draft(pid, base_dir=base_dir)
        paths = get_product_paths(pid, base_dir=base_dir)
        manifest = load_manifest(paths.manifest_json, pid)
        return {
            "product": prod,
            "source": src.model_dump() if src else None,
            "draft": summarize_draft(draft) if draft else None,
            "vault": [_vault_item_dict(x, pid) for x in manifest.items],
        }

    @router.delete("/products/{product_id}")
    def delete_product(product_id: str):
        pid = safe_product_id(product_id)
        prod = store.get_product(pid)
        if not prod:
            raise HTTPException(404, "Không tìm thấy sản phẩm")
        store.delete_product(pid)
        paths = get_product_paths(pid, base_dir=base_dir)
        shutil.rmtree(paths.root, ignore_errors=True)
        return {"ok": True, "product_id": pid}

    @router.patch("/products/{product_id}/price")
    def confirm_price(product_id: str, req: PriceConfirmRequest):
        pid = safe_product_id(product_id)
        store.set_price(pid, req.confirmed_price_today)
        src = load_product_source(pid, base_dir=base_dir)
        if src:
            from .ingest import save_product_source

            src.confirmed_price_today = req.confirmed_price_today.strip()
            save_product_source(src, base_dir=base_dir)
        draft = load_draft(pid, base_dir=base_dir)
        if draft:
            draft.confirmed_price_today = req.confirmed_price_today.strip()
            save_draft(draft, base_dir=base_dir)
        return {"ok": True, "confirmed_price_today": req.confirmed_price_today.strip()}

    # ── Dual-Source Ingestion & Bookmarklet ──────────────────────────────────

    @router.get("/bookmarklet")
    def get_bookmarklet(request: Request):
        origin = f"{request.url.scheme}://{request.url.netloc}"
        return {"snippet": build_bookmarklet_snippet(origin)}

    @router.options("/ingest/receive")
    def ingest_cors_preflight():
        return Response(
            status_code=204,
            headers={
                "Access-Control-Allow-Origin": "*",
                "Access-Control-Allow-Methods": "POST, OPTIONS",
                "Access-Control-Allow-Headers": "Content-Type",
            },
        )

    @router.post("/ingest/receive")
    def receive_ingest(payload: ReceiverIngestPayload):
        pid = safe_product_id(payload.product_id)
        payload.product_id = pid
        src = ingest_from_receiver(payload, base_dir=base_dir)
        store.upsert_product(
            pid,
            src.product_name,
            confirmed_price_today=src.confirmed_price_today,
        )
        return JSONResponse(
            content=src.model_dump(),
            headers={"Access-Control-Allow-Origin": "*"},
        )

    @router.post("/products/{product_id}/ingest")
    def manual_ingest(product_id: str, req: ManualIngestRequest):
        pid = safe_product_id(product_id)
        src = ingest_manual(pid, req, base_dir=base_dir)
        store.upsert_product(pid, src.product_name, confirmed_price_today=src.confirmed_price_today)
        return src.model_dump()

    @router.options("/import-from-extension")
    def import_extension_preflight():
        return Response(
            status_code=204,
            headers={
                "Access-Control-Allow-Origin": "*",
                "Access-Control-Allow-Methods": "POST, OPTIONS",
                "Access-Control-Allow-Headers": "Content-Type",
            },
        )

    @router.post("/import-from-extension")
    def import_extension(payload: ExtensionImportPayload):
        matched_pid = None
        if not (payload.product_id or "").strip():
            hit = store.find_by_shop_source(payload.product_url, payload.product_name)
            if hit:
                matched_pid = hit["product_id"]
        src, created = import_from_extension(payload, matched_product_id=matched_pid, base_dir=base_dir)
        store.upsert_product(
            src.product_id,
            src.product_name,
            confirmed_price_today=src.confirmed_price_today,
            shop_source=src.source_url,
        )
        return JSONResponse(
            content={
                "ok": True,
                "created": created,
                "product_id": src.product_id,
                "product_name": src.product_name,
                "confirmed_price_today": src.confirmed_price_today,
                "source_url": src.source_url,
                "review_count": len(src.shop_reviews),
                "media_count": len(src.review_media),
            },
            headers={"Access-Control-Allow-Origin": "*"},
        )

    @router.post("/products/{product_id}/review-media/download")
    def download_review_media_job(product_id: str, req: ReviewMediaDownloadRequest):
        pid = safe_product_id(product_id)

        def run(progress):
            return download_selected_review_media(
                pid,
                req.media_ids,
                select_as_broll=req.select_as_broll,
                permission_noted=req.permission_noted,
                base_dir=base_dir,
                on_progress=progress,
            )

        job = job_mgr.submit(
            "affiliate_review_media_dl",
            f"Tải review media: {pid} ({len(req.media_ids)})",
            run,
            [f"count={len(req.media_ids)}"],
            queue_name="crawl",
        )
        return job_mgr.get(job.id)

    @router.patch("/products/{product_id}/review-media/{media_id}")
    def patch_review_media(product_id: str, media_id: str, req: ReviewMediaPatchRequest):
        pid = safe_product_id(product_id)
        src = load_product_source(pid, base_dir=base_dir)
        if not src:
            raise HTTPException(404, "Không tìm thấy sản phẩm")
        target = next((m for m in src.review_media if m.id == media_id), None)
        if not target:
            raise HTTPException(404, "Không tìm thấy media review")
        if req.selected_as_broll is not None:
            target.selected_as_broll = bool(req.selected_as_broll)
            if target.vault_video_id:
                try:
                    set_selected_for_render(pid, target.vault_video_id, bool(req.selected_as_broll), base_dir=base_dir)
                except KeyError:
                    pass
        if req.permission_noted is not None:
            target.permission_noted = bool(req.permission_noted)
        save_product_source(src, base_dir=base_dir)
        return target.model_dump()

    # ── Media Vault & Permission Gate ────────────────────────────────────────

    @router.get("/products/{product_id}/vault")
    def get_vault(product_id: str):
        pid = safe_product_id(product_id)
        paths = get_product_paths(pid, base_dir=base_dir)
        manifest = load_manifest(paths.manifest_json, pid)
        return {
            "product_id": pid,
            "items": [_vault_item_dict(x, pid) for x in manifest.items],
        }

    @router.post("/products/{product_id}/vault/download")
    async def vault_download(product_id: str, req: VaultDownloadRequest):
        pid = safe_product_id(product_id)
        try:
            item = await asyncio.to_thread(download_reference_video, pid, req.url, base_dir=base_dir)
        except YtDlpNotInstalledError as e:
            raise HTTPException(503, str(e))
        except DuplicateVideoError as e:
            raise HTTPException(409, str(e))
        except (ValueError, DownloadFailedError) as e:
            raise HTTPException(400, str(e))
        return _vault_item_dict(item, pid)

    @router.post("/products/{product_id}/vault/self-shot")
    async def vault_upload_self_shot(
        product_id: str,
        file: UploadFile = File(...),
        caption: str = Form("Tự quay"),
    ):
        pid = safe_product_id(product_id)
        suffix = Path(file.filename or "clip.mp4").suffix.lower() or ".mp4"
        if suffix not in {".mp4", ".mov", ".webm", ".mkv"}:
            raise HTTPException(400, "Chỉ hỗ trợ video .mp4, .mov, .webm, .mkv")
        with tempfile.TemporaryDirectory() as tmp:
            tmp_file = Path(tmp) / f"upload{suffix}"
            tmp_file.write_bytes(await file.read())
            try:
                item = await asyncio.to_thread(import_self_shot, pid, tmp_file, caption=caption, base_dir=base_dir)
            except ValueError as e:
                raise HTTPException(409, str(e))
        return _vault_item_dict(item, pid)

    @router.post("/products/{product_id}/vault/{video_id}/contacted")
    def vault_mark_contacted(product_id: str, video_id: str):
        pid = safe_product_id(product_id)
        try:
            item = mark_contacted(pid, video_id, base_dir=base_dir)
        except KeyError as e:
            raise HTTPException(404, str(e))
        except ValueError as e:
            raise HTTPException(400, str(e))
        return _vault_item_dict(item, pid)

    @router.post("/products/{product_id}/vault/{video_id}/approve")
    async def vault_approve(
        product_id: str,
        video_id: str,
        permission_note: str = Form(""),
        trim_ranges_json: str = Form("[]"),
        proof: UploadFile | None = File(None),
    ):
        pid = safe_product_id(product_id)
        try:
            raw_ranges = json.loads(trim_ranges_json or "[]")
            trim_ranges = [(float(a), float(b)) for a, b in raw_ranges]
        except Exception:
            raise HTTPException(400, "trim_ranges_json không hợp lệ")

        with tempfile.TemporaryDirectory() as tmp:
            proof_path = None
            if proof and proof.filename:
                suf = Path(proof.filename).suffix.lower() or ".png"
                proof_path = Path(tmp) / f"proof{suf}"
                proof_path.write_bytes(await proof.read())
            try:
                item = approve_video(
                    pid,
                    video_id,
                    permission_note=permission_note,
                    trim_ranges=trim_ranges,
                    proof_src_path=proof_path,
                    base_dir=base_dir,
                )
            except KeyError as e:
                raise HTTPException(404, str(e))
            except ValueError as e:
                raise HTTPException(400, str(e))
        return _vault_item_dict(item, pid)

    @router.post("/products/{product_id}/vault/{video_id}/reject")
    def vault_reject(product_id: str, video_id: str, req: VaultRejectRequest):
        pid = safe_product_id(product_id)
        try:
            item = reject_video(pid, video_id, reason=req.reason, base_dir=base_dir)
        except KeyError as e:
            raise HTTPException(404, str(e))
        except ValueError as e:
            raise HTTPException(400, str(e))
        return _vault_item_dict(item, pid)

    @router.put("/products/{product_id}/vault/{video_id}/trim")
    def vault_trim(product_id: str, video_id: str, req: VaultTrimRequest):
        pid = safe_product_id(product_id)
        try:
            item = update_trim_ranges(pid, video_id, req.trim_ranges, base_dir=base_dir)
        except KeyError as e:
            raise HTTPException(404, str(e))
        return _vault_item_dict(item, pid)

    @router.patch("/products/{product_id}/vault/{video_id}/select")
    def vault_toggle_select(product_id: str, video_id: str, req: VaultSelectRequest):
        pid = safe_product_id(product_id)
        try:
            item = set_selected_for_render(pid, video_id, req.selected, base_dir=base_dir)
        except KeyError as e:
            raise HTTPException(404, str(e))
        return _vault_item_dict(item, pid)

    @router.post("/products/{product_id}/vault/import-review-media")
    async def vault_import_review_media(product_id: str, req: ReviewMediaImportRequest):
        pid = safe_product_id(product_id)
        payload = [x.model_dump() for x in req.items]
        result = await asyncio.to_thread(import_review_media_batch, pid, payload, base_dir=base_dir)
        return {
            "imported": [_vault_item_dict(x, pid) for x in result["imported"]],
            "skipped": result["skipped"],
            "errors": result["errors"],
        }

    @router.get("/products/{product_id}/vault/{video_id}/dm-template")
    def vault_dm_template(product_id: str, video_id: str):
        pid = safe_product_id(product_id)
        prod = store.get_product(pid)
        paths = get_product_paths(pid, base_dir=base_dir)
        manifest = load_manifest(paths.manifest_json, pid)
        item = next((x for x in manifest.items if x.video_id == video_id), None)
        if not item:
            raise HTTPException(404, "Không tìm thấy video")
        return {
            "text": generate_dm_template(
                item.creator_handle,
                item.source_url,
                prod["name"] if prod else pid,
            )
        }

    # ── AI Fusion Director & Review ──────────────────────────────────────────

    @router.post("/products/{product_id}/direct")
    async def ai_fusion_direct(product_id: str, req: AffiliateDirectRequest):
        pid = safe_product_id(product_id)
        try:
            return await asyncio.to_thread(
                generate_fusion_draft,
                pid,
                extra_instruction=req.extra_instruction,
                target_duration=req.target_duration,
                story_style=req.story_style,
                two_pass_polish=req.two_pass_polish,
                template_id=req.template_id,
                base_dir=base_dir,
            )
        except ValueError as e:
            raise HTTPException(400, str(e))
        except Exception as e:
            log.exception("Affiliate AI Fusion lỗi")
            raise HTTPException(500, str(e))

    @router.get("/products/{product_id}/draft")
    def get_draft(product_id: str):
        pid = safe_product_id(product_id)
        d = load_draft(pid, base_dir=base_dir)
        if not d:
            raise HTTPException(404, "Chưa có kịch bản nháp")
        return summarize_draft(d)

    @router.put("/products/{product_id}/draft")
    def update_draft(product_id: str, draft: AffiliateScriptDraft):
        pid = safe_product_id(product_id)
        draft.product_id = pid
        save_draft(draft, base_dir=base_dir)
        return summarize_draft(draft)

    @router.post("/products/{product_id}/check-claims")
    def scan_claims(draft: AffiliateScriptDraft):
        return {"hits": [h.model_dump() for h in check_risky_claims([s.model_dump() for s in draft.scenes])]}

    # ── Preflight / Preview / Render ─────────────────────────────────────────

    @router.post("/products/{product_id}/preflight")
    async def affiliate_preflight(product_id: str, req: AffiliateRenderRequest):
        pid = safe_product_id(product_id)
        try:
            return await asyncio.to_thread(
                preflight_affiliate,
                pid,
                card_layout_preset=req.card_layout_preset,
                voice=req.voice,
                base_dir=base_dir,
            )
        except (NoApprovedBrollError, PriceNotConfirmedError, ValueError) as e:
            raise HTTPException(400, str(e))

    @router.post("/products/{product_id}/preview")
    async def affiliate_preview(product_id: str, req: AffiliateRenderRequest):
        pid = safe_product_id(product_id)
        try:
            out_path, duration = await asyncio.to_thread(
                preview_affiliate,
                pid,
                card_layout_preset=req.card_layout_preset,
                voice=req.voice,
                base_dir=base_dir,
            )
        except (NoApprovedBrollError, PriceNotConfirmedError, ValueError) as e:
            raise HTTPException(400, str(e))
        return {"url": f"/preview/{out_path.name}?v={int(time.time())}", "duration": duration}

    def _submit_affiliate_render(
        pid: str,
        card_layout_preset: CardLayoutPreset,
        voice: str | None = None,
    ):
        from .review import build_render_spec

        spec = build_render_spec(
            pid,
            card_layout_preset=card_layout_preset,
            voice=voice,
            base_dir=base_dir,
        )
        prefetch_items = [
            (seg.read_text.strip(), seg.voice or spec.voice, spec.precision)
            for seg in spec.segments
            if seg.read_text.strip()
        ]
        retry_payload = {
            "product_id": pid,
            "card_layout_preset": card_layout_preset,
            "voice": voice,
        }

        def run(progress):
            return render_affiliate(
                pid,
                card_layout_preset=card_layout_preset,
                voice=voice,
                store=store,
                base_dir=base_dir,
                on_progress=progress,
            )

        return job_mgr.submit(
            "affiliate_render",
            f"Affiliate: {pid}",
            run,
            [f"preset={card_layout_preset}"],
            queue_name="render",
            retry_payload=retry_payload,
            prefetch_items=prefetch_items,
        )

    job_mgr.register_retry_handler(
        "affiliate_render",
        lambda p: _submit_affiliate_render(
            p["product_id"],
            p.get("card_layout_preset", "visual_subtitle"),
            p.get("voice"),
        ),
    )

    @router.post("/products/{product_id}/render")
    def affiliate_render(product_id: str, req: AffiliateRenderRequest):
        pid = safe_product_id(product_id)
        try:
            job = _submit_affiliate_render(
                pid,
                req.card_layout_preset,
                req.voice,
            )
        except (NoApprovedBrollError, PriceNotConfirmedError, ValueError) as e:
            raise HTTPException(400, str(e))
        return job_mgr.get(job.id)

    @router.get("/videos")
    def list_affiliate_videos(product_id: str | None = None):
        items = store.list_videos(safe_product_id(product_id) if product_id else None)
        for v in items:
            try:
                rel = Path(v["path"]).resolve().relative_to(root_dir).as_posix()
                v["url"] = f"/affiliate-files/{rel}"
            except ValueError:
                v["url"] = None
            v["folder"] = str(Path(v["path"]).parent)
        return items

    @router.post("/videos/{video_id}/open")
    def open_affiliate_video_folder(video_id: int):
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

    return router
