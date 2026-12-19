"""Script builder converting crawled Threads posts & replies into Card Segments."""

from __future__ import annotations

from core import cards, sanitizer, tts
from core.spec import Segment


def first_image(post: dict) -> str | None:
    for m in post.get("media") or []:
        if m.get("type") == "image" and m.get("path"):
            return m["path"]
        if m.get("type") == "video" and m.get("thumb_path"):
            return m["thumb_path"]
    return None


def is_self_thread(reply: dict, post: dict) -> bool:
    """Author self-continuation of a thread."""
    if reply.get("thread_code"):
        return reply["thread_code"] == post["code"]
    return reply["username"] == post["username"]


def build_script(post: dict, reply_codes: list[str], max_lines: int = 5, with_image: bool = True) -> list[Segment]:
    """Turn a post + chosen replies into card segments with default read text."""
    by_code = {r["code"]: r for r in post["replies"]}
    segments: list[Segment] = []

    def add(p: dict, kind: str) -> None:
        is_continuation = kind == "reply" and is_self_thread(p, post)
        image = first_image(p) if with_image else None
        width = cards.POST_TEXT_W if kind == "post" else cards.COMMENT_TEXT_W
        clean_text = sanitizer.sanitize_display_text(p["text"])
        line_cap = max(2, max_lines - (2 if image else 0))
        pages = cards.paginate(clean_text, line_cap, width) if clean_text else [""]
        last = len(pages) - 1
        for i, page in enumerate(pages):
            segments.append(Segment(
                post_code=post["code"],
                kind=kind,
                code=p["code"],
                username=p["username"],
                avatar_path=p.get("avatar_path"),
                verified=p["user_verified"],
                reply_to=None if (kind == "post" or is_continuation) else p.get("reply_to_username"),
                display_text=page,
                read_text=tts.normalize_for_speech(page),
                published_at=p.get("published_at"),
                likes=p["like_count"] if i == last else None,
                replies=p["reply_count"] if i == last else None,
                reposts=p["repost_count"] if i == last else None,
                image_path=image if i == 0 else None,
                page_label=f"{i + 1}/{len(pages)}" if len(pages) > 1 else None,
                badge=p.get("badge"),
            ))

    add(post, "post")
    for code in reply_codes:
        if code in by_code:
            add(by_code[code], "reply")
    return segments
