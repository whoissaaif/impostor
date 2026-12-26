"""Renders the legacy raster launcher icons from the same geometry as the vectors.

The adaptive icon in `res/mipmap-anydpi/` is what every supported device
actually shows: `minSdk` is 30, and an `anydpi` resource beats every density
qualifier, so nothing here is loaded at runtime. They are kept and kept correct
because tools outside the OS do read them — F-Droid extracts an app's icon from
the raster mipmaps rather than rendering the vector.

The composition is the square one, matching `web/public/favicon.svg` rather than
`ic_launcher_foreground.xml`: a legacy icon is not masked, so the card can sit
larger in the frame than the adaptive safe zone allows.

    python tools/render_launcher_icons.py

Needs Pillow. Run it only when the mark changes; the output is committed.
"""
from __future__ import annotations

import os

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
RES = os.path.join(HERE, os.pardir, "app", "src", "main", "res")

# Arcade tokens, as in ui/theme/Color.kt.
ACCENT = (255, 217, 61, 255)
INK = (11, 11, 11, 255)
PAPER = (255, 255, 255, 255)
DANGER = (255, 83, 118, 255)

# Launcher icon sizes, in px, by density bucket.
DENSITIES = {
    "mdpi": 48,
    "hdpi": 72,
    "xhdpi": 96,
    "xxhdpi": 144,
    "xxxhdpi": 192,
}

# Drawn at this multiple and scaled down, because Pillow does not antialias
# shape edges and a 48px icon drawn directly looks shredded.
SUPERSAMPLE = 8

# The mark, in a 64-unit square. One source for both the raster and the SVG.
UNIT = 64.0
SHADOW = (19, 16, 31, 38, 5)          # x, y, w, h, radius
CARD = (15, 12, 31, 38, 5)
CARD_STROKE = 3.0
DOT = (30.5, 31.0, 8.0)               # cx, cy, r
DOT_STROKE = 2.5
CORNER = 12.0                         # of the square icon's own rounding


def render(size: int, round_icon: bool) -> Image.Image:
    big = size * SUPERSAMPLE
    s = big / UNIT
    canvas = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas)

    # The ground. A legacy icon carries its own silhouette, so the shape is
    # baked in here rather than left to the launcher.
    if round_icon:
        draw.ellipse((0, 0, big - 1, big - 1), fill=ACCENT)
    else:
        draw.rounded_rectangle((0, 0, big - 1, big - 1), radius=CORNER * s, fill=ACCENT)

    x, y, w, h, r = SHADOW
    draw.rounded_rectangle((x * s, y * s, (x + w) * s, (y + h) * s), radius=r * s, fill=INK)

    # Pillow draws an outline inward from the box; SVG centres a stroke on the
    # path. Growing the box by half the stroke makes the two agree.
    x, y, w, h, r = CARD
    pad = CARD_STROKE / 2
    draw.rounded_rectangle(
        ((x - pad) * s, (y - pad) * s, (x + w + pad) * s, (y + h + pad) * s),
        radius=(r + pad) * s,
        fill=PAPER,
        outline=INK,
        width=max(1, round(CARD_STROKE * s)),
    )

    cx, cy, rad = DOT
    pad = DOT_STROKE / 2
    draw.ellipse(
        ((cx - rad - pad) * s, (cy - rad - pad) * s, (cx + rad + pad) * s, (cy + rad + pad) * s),
        fill=DANGER,
        outline=INK,
        width=max(1, round(DOT_STROKE * s)),
    )

    return canvas.resize((size, size), Image.LANCZOS)


def main() -> None:
    for bucket, size in DENSITIES.items():
        folder = os.path.join(RES, "mipmap-" + bucket)
        os.makedirs(folder, exist_ok=True)
        for name, is_round in (("ic_launcher", False), ("ic_launcher_round", True)):
            path = os.path.join(folder, name + ".webp")
            render(size, is_round).save(path, "WEBP", lossless=True, quality=100, method=6)
            print("wrote %-44s %dx%d" % (os.path.relpath(path, os.path.join(HERE, os.pardir)), size, size))


if __name__ == "__main__":
    main()
