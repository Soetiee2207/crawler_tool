"""PII sanitizer stripping usernames, avatars, phones, emails, and tracking URLs before saving."""

from __future__ import annotations

import re

_URL_RE = re.compile(r"https?://\S+|www\.\S+", re.IGNORECASE)
_HANDLE_RE = re.compile(r"(?<![\w.])@[A-Za-z0-9_.]{2,32}")
_EMAIL_RE = re.compile(r"[A-Za-z0-9_.+-]+@[A-Za-z0-9-]+\.[A-Za-z0-9.-]+")
_PHONE_RE = re.compile(r"(?<!\d)(?:\+84|0)[35789]\d{8}(?!\d)")
_AUTHOR_PREFIX_RE = re.compile(r"^(?:author|user|khách|người mua|review(?:er)?)\s*[:|-]\s*", re.IGNORECASE)

PII_DICT_KEYS = {"avatar_url", "author_name", "username", "user_id", "phone", "email", "profile_url", "avatar"}


def strip_pii_text(text: str) -> str:
    if not text:
        return ""
    s = _URL_RE.sub("", text)
    s = _EMAIL_RE.sub("[email]", s)
    s = _PHONE_RE.sub("[sdt]", s)
    s = _HANDLE_RE.sub("", s)
    s = _AUTHOR_PREFIX_RE.sub("", s.strip())
    s = re.sub(r"[ \t]{2,}", " ", s)
    return s.strip()


def sanitize_review_record(raw: dict) -> dict:
    """Drop all personal author/avatar keys and scrub PII from review body."""
    cleaned = {}
    for k, v in raw.items():
        if k.lower() in PII_DICT_KEYS:
            continue
        if isinstance(v, str):
            cleaned[k] = strip_pii_text(v)
        else:
            cleaned[k] = v
    if "text" in cleaned:
        cleaned["text"] = strip_pii_text(str(cleaned["text"]))
    return cleaned
