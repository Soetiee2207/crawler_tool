"""Affiliate Media Vault: decoupled video crawler, permission state machine, and B-roll guardrail."""

from .broll_builder import NoApprovedBrollError, build_clips
from .dm_template import generate_dm_template
from .downloader import (
    DownloadFailedError,
    DuplicateVideoError,
    YtDlpNotInstalledError,
    download_reference_video,
)
from .manifest import VaultManifest, VaultVideoItem, load_manifest, save_manifest
from .review_media_downloader import (
    download_review_image,
    download_review_video,
    download_selected_review_media,
    import_review_media_batch,
)
from .state_machine import (
    approve_video,
    import_self_shot,
    mark_contacted,
    reject_video,
    set_selected_for_render,
    update_trim_ranges,
)

__all__ = [
    "DownloadFailedError",
    "DuplicateVideoError",
    "NoApprovedBrollError",
    "VaultManifest",
    "VaultVideoItem",
    "YtDlpNotInstalledError",
    "approve_video",
    "build_clips",
    "download_reference_video",
    "download_review_image",
    "download_review_video",
    "download_selected_review_media",
    "generate_dm_template",
    "import_review_media_batch",
    "import_self_shot",
    "load_manifest",
    "mark_contacted",
    "reject_video",
    "save_manifest",
    "set_selected_for_render",
    "update_trim_ranges",
]
