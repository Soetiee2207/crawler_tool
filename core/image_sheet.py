"""Contact-sheet builder packing multiple images into one compact JPEG for token-efficient vision input."""

from __future__ import annotations

import logging
import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from . import cards

log = logging.getLogger(__name__)


def _load_first_frame(path: Path) -> Image.Image | None:
    try:
        with Image.open(path) as img:
            if getattr(img, "is_animated", False):
                img.seek(0)
            return img.convert("RGB")
    except Exception as e:
        log.warning("Không đọc được ảnh %s: %s", path.name, e)
        return None


def build_contact_sheet(
    labeled_images: list[tuple[str, Path]],
    out_path: Path,
    *,
    tile_size: int = 320,
    cols: int = 4,
    quality: int = 80,
) -> Path | None:
    """Arrange `(label, image_path)` pairs into a labeled grid JPEG and return `out_path`, or None if empty."""
    tiles: list[tuple[str, Image.Image]] = []
    for label, path in labeled_images:
        if not path or not Path(path).is_file():
            continue
        frame = _load_first_frame(Path(path))
        if frame is not None:
            tiles.append((label, frame))

    if not tiles:
        return None

    actual_cols = max(1, min(cols, len(tiles)))
    rows = math.ceil(len(tiles) / actual_cols)
    sheet_w = actual_cols * tile_size
    sheet_h = rows * tile_size
    sheet = Image.new("RGB", (sheet_w, sheet_h), (24, 24, 27))
    draw = ImageDraw.Draw(sheet)

    try:
        label_font = cards.font(24, bold=True)
    except Exception:
        label_font = ImageFont.load_default()

    for idx, (label, frame) in enumerate(tiles):
        r, c = divmod(idx, actual_cols)
        ox, oy = c * tile_size, r * tile_size

        # Letterbox inside tile keeping full text & meme edges intact
        copy_img = frame.copy()
        copy_img.thumbnail((tile_size - 8, tile_size - 8), Image.LANCZOS)
        px = ox + (tile_size - copy_img.width) // 2
        py = oy + (tile_size - copy_img.height) // 2
        sheet.paste(copy_img, (px, py))

        # Subtle tile border for clean cell separation
        draw.rectangle(
            (ox, oy, ox + tile_size - 1, oy + tile_size - 1),
            outline=(63, 63, 70),
            width=1,
        )

        # High-contrast label tag in top-left corner
        bbox = draw.textbbox((0, 0), label, font=label_font)
        tw = bbox[2] - bbox[0]
        th = bbox[3] - bbox[1]
        pad_x, pad_y = 10, 5
        tag_w = tw + pad_x * 2
        tag_h = th + pad_y * 2
        draw.rectangle((ox + 4, oy + 4, ox + 4 + tag_w, oy + 4 + tag_h), fill=(17, 17, 17))
        draw.text((ox + 4 + pad_x - bbox[0], oy + 4 + pad_y - bbox[1]), label, font=label_font, fill=(255, 212, 59))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path, "JPEG", quality=quality, optimize=True)
    return out_path
