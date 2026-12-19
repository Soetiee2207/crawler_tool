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
from .state_machine import approve_video, import_self_shot, mark_contacted, reject_video, update_trim_ranges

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
    "generate_dm_template",
    "import_self_shot",
    "load_manifest",
    "mark_contacted",
    "reject_video",
    "save_manifest",
    "update_trim_ranges",
]
