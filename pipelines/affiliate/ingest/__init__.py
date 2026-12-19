"""Affiliate dual-source ingestion package."""

from .parser import (
    ManualIngestRequest,
    ProductSource,
    ReceiverIngestPayload,
    build_bookmarklet_snippet,
    ingest_from_receiver,
    ingest_manual,
    load_product_source,
    save_product_source,
)
from .sanitizer_pii import sanitize_review_record, strip_pii_text

__all__ = [
    "ManualIngestRequest",
    "ProductSource",
    "ReceiverIngestPayload",
    "build_bookmarklet_snippet",
    "ingest_from_receiver",
    "ingest_manual",
    "load_product_source",
    "sanitize_review_record",
    "save_product_source",
    "strip_pii_text",
]
