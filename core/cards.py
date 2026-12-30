"""Render social post/comment cards, banners, and generic overlays as transparent PNGs (Pillow)."""

from __future__ import annotations

import math
import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

FONT_DIR = Path(__file__).resolve().parent / "assets" / "fonts"
EMOJI_FONT_CANDIDATES = [
    "/usr/share/fonts/noto/NotoColorEmoji.ttf",
    "/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf",
    "/usr/share/fonts/google-noto-emoji/NotoColorEmoji.ttf",
    "/System/Library/Fonts/Apple Color Emoji.ttc",
]

TEXT_SIZE = 42
U = TEXT_SIZE / 15
CARD_W = 940
PAD = round(16 * U)
AVATAR = round(36 * U)
GUTTER = round(12 * U)
LINE_H = int(TEXT_SIZE * 1.4)
POST_TEXT_W = CARD_W - 2 * PAD
COMMENT_TEXT_W = CARD_W - 2 * PAD - AVATAR - GUTTER
MAX_CARD_H = 1250

STAR_COLOR = (255, 196, 46, 255)

THEMES = {
    "dark": {
        "bg": (16, 16, 16, 255), "border": (51, 51, 51), "text": (243, 245, 247),
        "muted": (119, 119, 119), "icon": (204, 204, 204),
    },
    "light": {
        "bg": (255, 255, 255, 255), "border": (228, 228, 231), "text": (17, 17, 17),
        "muted": (113, 113, 122), "icon": (63, 63, 70),
    },
}

EMOJI_RE = re.compile(
    r"(?:[\U0001F1E6-\U0001F1FF]{2}"
    r"|[0-9#*]️?⃣"
    r"|[\U0001F000-\U0001FAFF☀-➿⬀-⯿←-⇿⌀-⏿©®‼⁉™ℹ〰〽]"
    r"[️\U0001F3FB-\U0001F3FF]*"
    r"(?:‍[\U0001F000-\U0001FAFF☀-➿⬀-⯿][️\U0001F3FB-\U0001F3FF]*)*)"
)


@lru_cache(maxsize=None)
def font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(FONT_DIR / ("NotoSans-Bold.ttf" if bold else "NotoSans-Regular.ttf")), size)


@lru_cache(maxsize=1)
def _emoji_font() -> ImageFont.FreeTypeFont | None:
    for path in EMOJI_FONT_CANDIDATES:
        if Path(path).exists():
            try:
                return ImageFont.truetype(path, 109)
            except OSError:
                continue
    return None


@lru_cache(maxsize=512)
def _emoji_image(cluster: str, size: int) -> Image.Image | None:
    ef = _emoji_font()
    if ef is None:
        return None
    img = Image.new("RGBA", (160, 160), (0, 0, 0, 0))
    ImageDraw.Draw(img).text((10, 10), cluster, font=ef, embedded_color=True)
    bbox = img.getbbox()
    if not bbox:
        return None
    return img.crop(bbox).resize((size, size), Image.LANCZOS)


@dataclass
class Atom:
    text: str
    emoji: bool
    width: float


def _atoms(text: str, f: ImageFont.FreeTypeFont) -> list[Atom]:
    atoms: list[Atom] = []
    pos = 0
    esize = f.size * 1.12
    for m in EMOJI_RE.finditer(text):
        atoms += _word_atoms(text[pos:m.start()], f)
        atoms.append(Atom(m.group(0), True, esize))
        pos = m.end()
    atoms += _word_atoms(text[pos:], f)
    return atoms


def _word_atoms(text: str, f: ImageFont.FreeTypeFont) -> list[Atom]:
    return [Atom(w, False, f.getlength(w)) for w in re.findall(r"\S+\s*|\s+", text)]


def wrap(text: str, f: ImageFont.FreeTypeFont, max_w: float) -> list[list[Atom]]:
    lines: list[list[Atom]] = []
    for para in text.split("\n"):
        line: list[Atom] = []
        width = 0.0
        for atom in _atoms(para, f):
            if line and width + atom.width - _trailing_space(atom, f) > max_w:
                lines.append(line)
                line, width = [], 0.0
                if not atom.emoji and not atom.text.strip():
                    continue
            if not atom.emoji and atom.width > max_w:
                for ch in atom.text:
                    cw = f.getlength(ch)
                    if width + cw > max_w and line:
                        lines.append(line)
                        line, width = [], 0.0
                    line.append(Atom(ch, False, cw))
                    width += cw
                continue
            line.append(atom)
            width += atom.width
        lines.append(line)
    return lines


def _trailing_space(atom: Atom, f: ImageFont.FreeTypeFont) -> float:
    if atom.emoji:
        return 0.0
    stripped = atom.text.rstrip()
    return atom.width - f.getlength(stripped) if stripped != atom.text else 0.0


def line_text(line: list[Atom]) -> str:
    return "".join(a.text for a in line).rstrip()


def draw_lines(
    img: Image.Image, lines: list[list[Atom]], x: int, y: int, f: ImageFont.FreeTypeFont,
    fill, line_h: int, stroke: int = 0, stroke_fill=None, align: str = "left", box_w: int = 0,
) -> int:
    draw = ImageDraw.Draw(img)
    for line in lines:
        lw = sum(a.width for a in line) - (_trailing_space(line[-1], f) if line else 0)
        cx = x + (box_w - lw) / 2 if align == "center" else x
        for a in line:
            if a.emoji:
                em = _emoji_image(a.text, int(f.size * 1.05))
                if em:
                    img.alpha_composite(em, (int(cx), int(y + (line_h - em.height) / 2)))
            else:
                draw.text((cx, y + (line_h - f.size * 1.36) / 2), a.text, font=f, fill=fill,
                          stroke_width=stroke, stroke_fill=stroke_fill)
            cx += a.width
        y += line_h
    return y


_SENTENCE_RE = re.compile(r"[^.!?…\n]*(?:[.!?…]+|\n+|$)\s*")


def paginate(text: str, max_lines: int = 5, width: int = POST_TEXT_W) -> list[str]:
    f = font(TEXT_SIZE)
    sentences = [s for s in _SENTENCE_RE.findall(text.strip()) if s]
    pages: list[str] = []
    cur = ""
    for sent in sentences:
        candidate = cur + sent
        if len(wrap(candidate.strip(), f, width)) <= max_lines:
            cur = candidate
            continue
        if cur.strip():
            pages.append(cur.strip())
        cur = sent
        lines = wrap(cur.strip(), f, width)
        while len(lines) > max_lines:
            pages.append(" ".join(line_text(line) for line in lines[:max_lines]).strip())
            lines = lines[max_lines:]
            cur = " ".join(line_text(line) for line in lines)
    if cur.strip():
        pages.append(cur.strip())
    return pages or [""]


def _circle_mask(size: int) -> Image.Image:
    mask = Image.new("L", (size * 4, size * 4), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, size * 4 - 1, size * 4 - 1), fill=255)
    return mask.resize((size, size), Image.LANCZOS)


def _avatar(path: str | None, username: str, ring) -> Image.Image:
    av = None
    if path and Path(path).exists():
        try:
            av = ImageOps.fit(Image.open(path).convert("RGBA"), (AVATAR, AVATAR), Image.LANCZOS)
        except OSError:
            av = None
    if av is None:
        hue = sum(map(ord, username)) % 360
        av = Image.new("RGBA", (AVATAR, AVATAR), f"hsl({hue}, 45%, 45%)")
        ImageDraw.Draw(av).text((AVATAR / 2, AVATAR / 2), username[:1].upper(), font=font(int(AVATAR * 0.45), True),
                                fill="white", anchor="mm")
    av.putalpha(_circle_mask(AVATAR))

    badge = round(AVATAR * 0.46)
    border = max(2, round(2.2 * U))
    out = Image.new("RGBA", (AVATAR + border, AVATAR + border), (0, 0, 0, 0))
    out.alpha_composite(av, (0, 0))
    s4 = (badge + 2 * border) * 4
    b = Image.new("RGBA", (s4, s4), (0, 0, 0, 0))
    d = ImageDraw.Draw(b)
    d.ellipse((0, 0, s4 - 1, s4 - 1), fill=ring)
    d.ellipse((border * 4, border * 4, s4 - border * 4 - 1, s4 - border * 4 - 1), fill="white")
    c, arm, w = s4 / 2, badge * 4 * 0.24, max(4, round(badge * 4 * 0.09))
    d.line([(c - arm, c), (c + arm, c)], fill="black", width=w)
    d.line([(c, c - arm), (c, c + arm)], fill="black", width=w)
    b = b.resize((badge + 2 * border, badge + 2 * border), Image.LANCZOS)
    out.alpha_composite(b, (AVATAR + border - b.width + border, AVATAR + border - b.height + border))
    return out


def _verified_badge(size: int) -> Image.Image:
    s = size * 4
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.ellipse((0, 0, s - 1, s - 1), fill=(0, 149, 246))
    d.line([(s * 0.28, s * 0.52), (s * 0.44, s * 0.68), (s * 0.73, s * 0.36)], fill="white", width=int(s * 0.11),
           joint="curve")
    return img.resize((size, size), Image.LANCZOS)


@lru_cache(maxsize=32)
def _icon(name: str, size: int, color: tuple) -> Image.Image:
    S = size * 4
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    w = max(4, round(S * 0.085))
    col = (*color, 255)
    P = lambda x, y: (x * S, y * S)  # noqa: E731

    if name == "heart":
        pts = []
        for i in range(120):
            t = 2 * math.pi * i / 120
            x = 16 * math.sin(t) ** 3
            y = 13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)
            pts.append(P(0.5 + x / 38, 0.47 - y / 38))
        d.line(pts + pts[:2], fill=col, width=w, joint="curve")
    elif name == "comment":
        box = (*P(0.1, 0.1), *P(0.9, 0.9))
        d.arc(box, start=140, end=110 + 360, fill=col, width=w)
        cx, cy, r = S / 2, S / 2, 0.4 * S - w / 2
        a1, a2 = math.radians(110), math.radians(140)
        p1 = (cx + r * math.cos(a1), cy + r * math.sin(a1))
        p2 = (cx + r * math.cos(a2), cy + r * math.sin(a2))
        d.line([p1, P(0.12, 0.9), p2], fill=col, width=w, joint="curve")
    elif name == "repost":
        d.line([P(0.2, 0.58), P(0.2, 0.36), P(0.26, 0.28), P(0.84, 0.28)], fill=col, width=w, joint="curve")
        d.line([P(0.7, 0.14), P(0.85, 0.28), P(0.7, 0.42)], fill=col, width=w, joint="curve")
        d.line([P(0.8, 0.42), P(0.8, 0.64), P(0.74, 0.72), P(0.16, 0.72)], fill=col, width=w, joint="curve")
        d.line([P(0.3, 0.58), P(0.15, 0.72), P(0.3, 0.86)], fill=col, width=w, joint="curve")
    elif name == "share":
        tip, left, inner, bottom = P(0.88, 0.12), P(0.1, 0.4), P(0.44, 0.56), P(0.6, 0.9)
        d.line([tip, left, inner, bottom, tip], fill=col, width=w, joint="curve")
        d.line([tip, inner], fill=col, width=w)
    elif name == "dots":
        for x in (0.2, 0.5, 0.8):
            r = S * 0.075
            d.ellipse((x * S - r, S / 2 - r, x * S + r, S / 2 + r), fill=col)
    return img.resize((size, size), Image.LANCZOS)


def _star(card: Image.Image, xy: tuple[float, float], size: int, color: tuple) -> None:
    S = size * 4
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    points = [
        (S / 2 + (S / 2 if i % 2 == 0 else S / 4.6) * math.sin(i * math.pi / 5),
         S / 2 - (S / 2 if i % 2 == 0 else S / 4.6) * math.cos(i * math.pi / 5))
        for i in range(10)
    ]
    ImageDraw.Draw(img).polygon(points, fill=color)
    card.alpha_composite(img.resize((size, size), Image.LANCZOS), (int(xy[0]), int(xy[1])))


def _fmt_count(n: int) -> str:
    if n >= 1_000_000:
        return f"{n / 1_000_000:.1f}".rstrip("0").rstrip(".") + "M"
    if n >= 1_000:
        return f"{n / 1_000:.1f}".rstrip("0").rstrip(".") + "K"
    return str(n)


def relative_time(iso: str | None) -> str:
    """Format ISO timestamp compactly ('3h', '2d', '5w')."""
    if not iso:
        return ""
    from datetime import datetime, timezone

    try:
        then = datetime.fromisoformat(iso)
    except ValueError:
        return ""
    if then.tzinfo is None:
        then = then.replace(tzinfo=timezone.utc)
    sec = max(0, (datetime.now(timezone.utc) - then).total_seconds())
    for unit, size in (("w", 604800), ("d", 86400), ("h", 3600), ("m", 60)):
        if sec >= size:
            n = int(sec // size)
            if unit == "w" and n > 52:
                return then.strftime("%m/%d/%y")
            return f"{n}{unit}"
    return "now"


def _rounded(img: Image.Image, radius: int) -> Image.Image:
    mask = Image.new("L", img.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, img.width - 1, img.height - 1), radius, fill=255)
    out = img.convert("RGBA")
    out.putalpha(mask)
    return out


def render_card(
    username: str,
    text: str,
    *,
    style: str = "post",
    avatar_path: str | None = None,
    verified: bool = False,
    published_at: str | None = None,
    likes: int | None = None,
    replies: int | None = None,
    reposts: int | None = None,
    image_path: str | None = None,
    page_label: str | None = None,
    badge: str | None = None,
    theme: str = "light",
    max_h: int = MAX_CARD_H,
) -> Image.Image:
    """Render a social post or comment card as RGBA PNG."""
    t = THEMES.get(theme, THEMES["light"])
    comment = style == "comment"
    f_name, f_meta, f_count = font(TEXT_SIZE, True), font(TEXT_SIZE), font(round(14 * U))
    col_x = PAD + AVATAR + GUTTER
    text_x, text_w = (col_x, COMMENT_TEXT_W) if comment else (PAD, POST_TEXT_W)

    name_h = round(TEXT_SIZE * 1.35)
    text_top = PAD + (name_h + round(2 * U) if comment else AVATAR + round(10 * U))
    icon = round(19.5 * U)
    actions_h = icon + round(14 * U) if likes is not None else 0
    has_image = bool(image_path and Path(image_path).exists())
    min_pic_room = 260

    f_text = font(TEXT_SIZE)
    line_h = LINE_H
    lines: list[list[Atom]] = []
    fixed = text_top + actions_h + PAD
    for body_size in (TEXT_SIZE, 38, 34, 30, 28, 26):
        f_text = font(body_size)
        line_h = LINE_H if body_size == TEXT_SIZE else int(body_size * 1.35)
        lines = wrap(text, f_text, text_w) if text.strip() else []
        fixed = text_top + len(lines) * line_h + actions_h + PAD
        room = max_h - fixed - round(12 * U)
        if (not has_image and fixed <= max_h) or (has_image and room >= min_pic_room):
            break

    # Final guardrail for extreme walls of text: truncate excess lines so card stays within max_h
    reserved_for_img = 200 if has_image else 0
    avail_body_h = max(line_h, max_h - (text_top + actions_h + PAD) - reserved_for_img)
    max_lines_fit = max(1, avail_body_h // line_h)
    if len(lines) > max_lines_fit:
        lines = lines[:max_lines_fit]
        last = line_text(lines[-1])
        if not last.endswith("…"):
            short = truncate_label(last, max(8, len(last) - 2))
            lines[-1] = _atoms(short, f_text)
        fixed = text_top + len(lines) * line_h + actions_h + PAD

    pic = None
    room = max_h - fixed - round(12 * U)
    if has_image and room >= 140:
        try:
            pic = Image.open(image_path).convert("RGB")
            pic.thumbnail((text_w, min(room, 640)), Image.LANCZOS)
            pic = _rounded(pic, round(8 * U))
        except OSError:
            pic = None
    pic_h = pic.height + round(10 * U) if pic else 0
    h = max(fixed + pic_h, PAD + AVATAR + PAD)

    shadow_pad = 30
    radius = round(14 * U)
    out = Image.new("RGBA", (CARD_W + 2 * shadow_pad, h + 2 * shadow_pad), (0, 0, 0, 0))
    shadow = Image.new("RGBA", out.size, (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle(
        (shadow_pad, shadow_pad + 8, shadow_pad + CARD_W, shadow_pad + h + 8), radius, fill=(0, 0, 0, 120)
    )
    out.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(16)))

    card = Image.new("RGBA", (CARD_W, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(card)
    d.rounded_rectangle((0, 0, CARD_W - 1, h - 1), radius, fill=t["bg"], outline=t["border"], width=max(2, round(U)))

    card.alpha_composite(_avatar(avatar_path, username, t["bg"][:3]), (PAD, PAD))
    name_y = PAD if comment else PAD + (AVATAR - name_h) // 2
    d.text((col_x, name_y), username, font=f_name, fill=t["text"])
    x = col_x + f_name.getlength(username) + round(6 * U)
    if verified:
        vb = round(14 * U)
        card.alpha_composite(_verified_badge(vb), (int(x), int(name_y + (name_h - vb) / 2 + U)))
        x += vb + round(6 * U)
    meta = badge or relative_time(published_at)
    if page_label:
        meta = f"{meta} · {page_label}" if meta else page_label
    if meta:
        stars = len(meta) - len(meta.lstrip("★☆"))
        for i, ch in enumerate(meta[:stars]):
            size = round(TEXT_SIZE * 0.8)
            _star(card, (x + i * (size + 3), name_y + (name_h - size) / 2), size, STAR_COLOR if ch == "★" else t["muted"])
        if stars:
            x += stars * (round(TEXT_SIZE * 0.8) + 3) + round(2 * U)
        d.text((x, name_y), meta[stars:], font=f_meta, fill=t["muted"])
    dots = _icon("dots", round(20 * U), t["muted"])
    card.alpha_composite(dots, (CARD_W - PAD - dots.width + round(4 * U), int(name_y + (name_h - dots.height) / 2)))

    y = text_top
    if lines:
        y = draw_lines(card, lines, text_x, y, f_text, t["text"], line_h)
    if pic:
        y += round(6 * U)
        card.alpha_composite(pic, (text_x, y))
        y += pic.height + round(4 * U)
    if likes is not None:
        y += round(12 * U)
        x = text_x - round(2 * U)
        for name, n in (("heart", likes), ("comment", replies), ("repost", reposts), ("share", None)):
            card.alpha_composite(_icon(name, icon, t["icon"]), (int(x), int(y)))
            x += icon + round(5 * U)
            if n:
                label = _fmt_count(n)
                d.text((x, y + (icon - f_count.size * 1.36) / 2), label, font=f_count, fill=t["icon"])
                x += f_count.getlength(label)
            x += round(16 * U)

    out.alpha_composite(card, (shadow_pad, shadow_pad))
    return out


def render_watermark(text: str, size: int = 36, alpha: int = 135) -> Image.Image:
    """Chữ trắng mờ (~53% opacity) viền tối mảnh, đặt cố định ở vùng an toàn dưới màn hình."""
    f = font(size, True)
    stroke = 2
    x0, y0, x1, y1 = f.getbbox(text, stroke_width=stroke)
    img = Image.new("RGBA", (x1 - x0 + 4, y1 - y0 + 4), (0, 0, 0, 0))
    ImageDraw.Draw(img).text((2 - x0, 2 - y0), text, font=f, fill=(255, 255, 255, alpha),
                             stroke_width=stroke, stroke_fill=(0, 0, 0, alpha // 2))
    return img


def render_title(text: str, max_w: int = 980) -> Image.Image:
    """Bold white title with black outline, centered, max 3 lines."""
    f = font(64, True)
    lines = wrap(text.strip(), f, max_w - 40)[:3]
    line_h = int(64 * 1.3)
    img = Image.new("RGBA", (max_w, len(lines) * line_h + 30), (0, 0, 0, 0))
    draw_lines(img, lines, 20, 12, f, "white", line_h, stroke=7, stroke_fill="black", align="center", box_w=max_w - 40)
    return img


def _parse_hex_rgba(color: str, default: tuple[int, int, int, int]) -> tuple[int, int, int, int]:
    c = (color or "").strip().lstrip("#")
    try:
        if len(c) == 6:
            return int(c[0:2], 16), int(c[2:4], 16), int(c[4:6], 16), 255
        if len(c) == 8:
            return int(c[0:2], 16), int(c[2:4], 16), int(c[4:6], 16), int(c[6:8], 16)
    except ValueError:
        pass
    return default


def render_overlay_banner(
    text: str,
    *,
    kind: str = "cta_banner",
    bg_color: str = "#111111E6",
    text_color: str = "#FFFFFF",
    max_w: int = 920,
) -> Image.Image:
    """Render pill/banner PNG cho overlay tùy chọn (CTA, tag giá, badge)."""
    font_size = 38 if kind in ("badge", "price_tag") else 40
    f = font(font_size, True)
    pad_x = 34
    pad_y = 18
    lines = wrap(text.strip(), f, max_w - pad_x * 2)[:2]
    line_h = int(font_size * 1.32)
    max_line_w = max(
        (sum(a.width for a in line) for line in lines),
        default=120.0,
    )
    w = min(max_w, max(200, int(max_line_w + pad_x * 2)))
    h = max(68, len(lines) * line_h + pad_y * 2)
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    bg_rgba = _parse_hex_rgba(bg_color, (17, 17, 17, 230))
    fg_rgba = _parse_hex_rgba(text_color, (255, 255, 255, 255))
    draw = ImageDraw.Draw(img)
    radius = 24 if kind == "cta_banner" else 18
    draw.rounded_rectangle((0, 0, w - 1, h - 1), radius=radius, fill=bg_rgba, outline=(255, 255, 255, 70), width=2)
    draw_lines(img, lines, pad_x, pad_y, f, fg_rgba, line_h, align="center", box_w=w - pad_x * 2)
    return img


def truncate_label(text: str, max_chars: int = 28) -> str:
    """Shorten a badge label cleanly at word boundary without breaking mid-word."""
    clean = " ".join((text or "").split()).strip()
    if len(clean) <= max_chars:
        return clean
    cut = clean[: max_chars - 1].rsplit(" ", 1)[0].strip()
    if not cut:
        cut = clean[: max_chars - 1].strip()
    return f"{cut}…"


def render_pill_badge(
    text: str,
    *,
    max_w: int = 860,
    max_chars: int = 28,
    bg_color: str = "#111111CC",
    text_color: str = "#FFFFFF",
) -> Image.Image:
    """Compact single-line pill badge with auto-fit font so text never clips."""
    label = truncate_label(text, max_chars=max_chars)
    pad_x, pad_y = 30, 14
    chosen_font = font(34, True)
    for size in (36, 34, 32, 30, 28, 26, 24):
        f = font(size, True)
        if f.getlength(label) + pad_x * 2 <= max_w:
            chosen_font = f
            break
    tw = chosen_font.getlength(label)
    w = min(max_w, max(160, int(tw + pad_x * 2)))
    h = int(chosen_font.size * 1.38) + pad_y * 2
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    bg_rgba = _parse_hex_rgba(bg_color, (17, 17, 17, 204))
    fg_rgba = _parse_hex_rgba(text_color, (255, 255, 255, 255))
    draw = ImageDraw.Draw(img)
    draw.rounded_rectangle((0, 0, w - 1, h - 1), radius=h // 2, fill=bg_rgba, outline=(255, 255, 255, 90), width=2)
    draw_lines(
        img,
        [_atoms(label, chosen_font)],
        pad_x,
        pad_y,
        chosen_font,
        fg_rgba,
        int(chosen_font.size * 1.38),
        align="center",
        box_w=w - pad_x * 2,
    )
    return img


def render_clean_subtitle(
    text: str,
    *,
    max_w: int = 960,
    max_lines: int = 2,
    font_size: int | None = None,
    text_color: str = "#FFFFFF",
    bg_color: str = "#0A0A0C",
    bg_alpha: int = 166,
) -> Image.Image:
    """Clean short subtitle with customizable rounded translucent pill, max 2 lines."""
    clean = " ".join((text or "").split()).strip()
    pad_x, pad_y = 34, 18
    if font_size is not None:
        base = max(30, min(56, int(font_size)))
        candidates = tuple(dict.fromkeys([base, max(30, base - 2), max(30, base - 4), max(30, base - 6), 34]))
    else:
        candidates = (46, 44, 42, 40, 38)
    chosen_font = font(candidates[-1], True)
    lines: list[list[Atom]] = []
    for size in candidates:
        f = font(size, True)
        wrapped = wrap(clean, f, max_w - pad_x * 2)
        if len(wrapped) <= max_lines:
            chosen_font = f
            lines = wrapped
            break
    if not lines:
        chosen_font = font(candidates[-1], True)
        lines = wrap(clean, chosen_font, max_w - pad_x * 2)[:max_lines]
        if lines:
            last = line_text(lines[-1])
            if not last.endswith("…"):
                short = truncate_label(last, max(8, len(last) - 2))
                lines[-1] = _atoms(short, chosen_font)

    line_h = int(chosen_font.size * 1.32)
    content_w = max(
        (sum(a.width for a in line) - (_trailing_space(line[-1], chosen_font) if line else 0.0) for line in lines),
        default=120.0,
    )
    w = min(max_w, max(220, int(content_w + pad_x * 2)))
    h = max(72, len(lines) * line_h + pad_y * 2)
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    bg_rgb = _parse_hex_rgba(bg_color, (10, 10, 12, 255))[:3]
    fg_rgba = _parse_hex_rgba(text_color, (255, 255, 255, 255))
    clamped_alpha = max(0, min(255, int(bg_alpha)))
    if clamped_alpha > 0:
        draw = ImageDraw.Draw(img)
        draw.rounded_rectangle((0, 0, w - 1, h - 1), radius=24, fill=(*bg_rgb, clamped_alpha))
    draw_lines(
        img,
        lines,
        pad_x,
        pad_y,
        chosen_font,
        fg_rgba,
        line_h,
        stroke=3 if clamped_alpha < 80 else 2,
        stroke_fill=(0, 0, 0, 220),
        align="center",
        box_w=w - pad_x * 2,
    )
    return img


def compose_product_slide(
    image_path: str | Path,
    *,
    width: int = 1080,
    height: int = 1920,
    blur_bg: bool = True,
    fg_width_frac: float = 0.80,
) -> Image.Image:
    """Compose a 9:16 slide from a product image (blur background for square/landscape images)."""
    src = Image.open(image_path).convert("RGB")
    sw, sh = src.size
    target_ratio = width / height
    src_ratio = sw / max(1, sh)

    # Tall portrait image close to 9:16 -> fill full frame cleanly
    if src_ratio <= target_ratio * 1.18:
        return ImageOps.fit(src, (width, height), method=Image.LANCZOS)

    # Square or landscape -> Gaussian-blurred darkened backdrop + sharp centered product image
    if blur_bg:
        bg = ImageOps.fit(src, (width, height), method=Image.LANCZOS)
        bg = bg.filter(ImageFilter.GaussianBlur(radius=36))
        dark = Image.new("RGB", (width, height), (12, 12, 16))
        canvas = Image.blend(bg, dark, 0.32).convert("RGBA")
    else:
        canvas = Image.new("RGBA", (width, height), (16, 16, 20, 255))

    frac = min(0.95, max(0.70, float(fg_width_frac)))
    fg_w = int(round(width * frac))
    fg_h = int(round(fg_w * sh / max(1, sw)))
    max_fg_h = int(round(height * 0.62))
    if fg_h > max_fg_h:
        fg_h = max_fg_h
        fg_w = int(round(fg_h * sw / max(1, sh)))
    fg = src.resize((fg_w, fg_h), Image.LANCZOS).convert("RGBA")

    # Rounded mask + soft shadow for crisp separation
    mask = Image.new("L", (fg_w, fg_h), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, fg_w - 1, fg_h - 1), radius=28, fill=255)
    x = (width - fg_w) // 2
    y = int(round(height * 0.41)) - fg_h // 2
    y = max(int(height * 0.16), min(int(height * 0.62) - fg_h, y))

    shadow = Image.new("RGBA", (fg_w + 40, fg_h + 40), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle((20, 20, fg_w + 19, fg_h + 19), radius=28, fill=(0, 0, 0, 120))
    shadow = shadow.filter(ImageFilter.GaussianBlur(radius=14))
    canvas.alpha_composite(shadow, (x - 20, y - 14))
    canvas.paste(fg, (x, y), mask)
    return canvas.convert("RGB")
