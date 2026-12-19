#!/usr/bin/env python3
"""Generate the WheelSeek toolbar icons from code.

Run with the bundled Python runtime (Pillow + numpy):
    python tools/generate_icons.py
"""

from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter


ROOT = Path(__file__).resolve().parents[1]
ICON_DIR = ROOT / "icons"
SIZE = 1024
SCALE = SIZE / 1024


def s(value: float) -> int:
    return round(value * SCALE)


def rounded_mask() -> Image.Image:
    mask = Image.new("L", (SIZE, SIZE), 0)
    draw = ImageDraw.Draw(mask)
    draw.rounded_rectangle((0, 0, SIZE - 1, SIZE - 1), radius=s(270), fill=255)
    return mask


def background() -> Image.Image:
    y, x = np.mgrid[0:SIZE, 0:SIZE].astype(np.float32)
    x /= SIZE
    y /= SIZE

    t = np.clip(0.60 * x + 0.40 * y, 0.0, 1.0)[..., None]
    start = np.array([255, 143, 79], dtype=np.float32)
    end = np.array([255, 54, 41], dtype=np.float32)
    rgb = start + (end - start) * t

    # A warm glow in the upper-left gives the flat gradient some depth.
    glow = np.exp(-(((x - 0.19) / 0.46) ** 2 + ((y - 0.10) / 0.42) ** 2))
    rgb += glow[..., None] * np.array([17, 22, 12], dtype=np.float32)

    # A soft vignette keeps the lower-right edge from looking washed out.
    vignette = np.clip((x + y - 1.12) / 0.86, 0, 1)
    rgb -= vignette[..., None] * np.array([18, 10, 6], dtype=np.float32)

    rgb = np.clip(rgb, 0, 255).astype(np.uint8)
    alpha = np.asarray(rounded_mask(), dtype=np.uint8)
    return Image.fromarray(np.dstack((rgb, alpha)), mode="RGBA")


def chevron_mask() -> Image.Image:
    layer = Image.new("L", (SIZE, SIZE), 0)
    draw = ImageDraw.Draw(layer)
    stroke = s(110)
    radius = stroke // 2
    polylines = [
        [(s(300), s(278)), (s(525), s(512)), (s(300), s(746))],
        [(s(500), s(278)), (s(725), s(512)), (s(500), s(746))],
    ]
    for points in polylines:
        draw.line(points, fill=255, width=stroke, joint="curve")
        for point in (points[0], points[-1]):
            draw.ellipse(
                (point[0] - radius, point[1] - radius, point[0] + radius, point[1] + radius),
                fill=255,
            )
    return layer


def build_icon() -> Image.Image:
    image = background()

    # A hairline highlight just inside the rounded tile edge.
    edge = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    edge_draw = ImageDraw.Draw(edge)
    edge_draw.rounded_rectangle(
        (s(5), s(5), SIZE - s(6), SIZE - s(6)),
        radius=s(265),
        outline=(255, 255, 255, 32),
        width=s(6),
    )
    image = Image.alpha_composite(image, edge)

    chevrons = chevron_mask()

    shadow = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    shadow.paste((63, 16, 9, 92), (s(0), s(20)), chevrons)
    shadow = shadow.filter(ImageFilter.GaussianBlur(s(18)))
    image = Image.alpha_composite(image, shadow)

    white = Image.new("RGBA", (SIZE, SIZE), (255, 252, 245, 255))
    image = Image.composite(white, image, chevrons)

    return image


def main() -> None:
    ICON_DIR.mkdir(parents=True, exist_ok=True)
    icon = build_icon()
    for size in (16, 32, 48, 128):
        icon.resize((size, size), Image.Resampling.LANCZOS).save(ICON_DIR / f"icon{size}.png", optimize=True)
    icon.resize((512, 512), Image.Resampling.LANCZOS).save(ROOT / "docs" / "icon-512.png", optimize=True)
    print("Generated:", ", ".join(str(p.relative_to(ROOT)) for p in sorted(ICON_DIR.glob("icon*.png"))))


if __name__ == "__main__":
    main()
