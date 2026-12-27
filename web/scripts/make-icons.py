"""
Draws the installable icons from the same shapes as `public/favicon.svg`.

Run it when the mark changes:

    py web/scripts/make-icons.py

The PNGs are committed, because a browser asks for them at install time and
the site is built by a Node-only CI that has no business rasterising images.
This is a developer tool, not a build step.

The mark is redrawn here rather than rasterised from the SVG, which sounds
like duplication and buys something: a maskable icon is not the same picture
scaled down. Android crops it to whatever shape the launcher likes, so the
artwork has to sit inside the safe circle with the background bleeding past
the edges, and iOS wants square corners because it rounds them itself. Three
framings of one mark, not one file at three sizes.
"""

from PIL import Image, ImageDraw

YELLOW = (255, 217, 61)
INK = (11, 11, 11)
PAPER = (255, 255, 255)
PINK = (255, 83, 118)

# Supersampled, then resized down: PIL draws no anti-aliasing of its own, and
# a hard-edged circle at 192px looks like a mistake rather than a style.
SS = 4


def draw(size: int, *, corner: float, art: float) -> Image.Image:
    """
    One icon.

    `corner` is the corner radius as a fraction of the side: the SVG's 12/64
    for the web icons, 0 where the platform does its own masking.

    `art` is how much of the side the card occupies, which is the whole of the
    maskable question. The safe zone is the inner 80%, and the card sits in a
    corner of its box rather than the middle, so it is scaled against the
    diagonal rather than the width.
    """
    n = size * SS
    img = Image.new('RGB', (n, n), YELLOW)
    d = ImageDraw.Draw(img)
    if corner > 0:
        # Transparent corners, so a browser that does not mask still sees the
        # rounded card the favicon shows.
        img.putalpha(255)
        mask = Image.new('L', (n, n), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, n - 1, n - 1], radius=corner * n, fill=255)
        img.putalpha(mask)
        d = ImageDraw.Draw(img)

    # The SVG's own geometry, in its 64-unit space, scaled into the art box.
    unit = n * art / 64
    off = (n - 64 * unit) / 2

    def at(*xs: float) -> list[float]:
        return [off + x * unit for x in xs]

    # The card behind, which is the whole reason the mark reads as two cards.
    d.rounded_rectangle(at(19, 16, 19 + 31, 16 + 38), radius=5 * unit, fill=INK)
    d.rounded_rectangle(
        at(15, 12, 15 + 31, 12 + 38),
        radius=5 * unit,
        fill=PAPER,
        outline=INK,
        width=max(1, round(3 * unit)),
    )
    r = 8 * unit
    cx, cy = at(30.5, 31)
    d.ellipse(
        [cx - r, cy - r, cx + r, cy + r],
        fill=PINK,
        outline=INK,
        width=max(1, round(2.5 * unit)),
    )
    return img.resize((size, size), Image.LANCZOS)


ICONS = [
    # Rounded, like the favicon: what a browser shows in a tab strip or a
    # bookmark, where nothing is masking it.
    ('icon-192.png', 192, 12 / 64, 1.0),
    ('icon-512.png', 512, 12 / 64, 1.0),
    # Maskable: square to the edge so the launcher can crop to a circle, a
    # squircle or a teardrop. 0.80 is arithmetic rather than taste. The card
    # spans 35 by 42 of the 64 units, so its corners sit 27.3 units from the
    # middle; at this scale that is 175px, against a safe radius of 205. The
    # corners are rounded and the box is a unit off-centre, which the margin
    # covers. Smaller than this and the mark floats in a field of yellow.
    ('icon-maskable-512.png', 512, 0.0, 0.80),
    # iOS rounds it itself, with a gentler superellipse than a launcher circle,
    # and composites onto white if there is any alpha — so square and opaque,
    # and nearly as full as the favicon.
    ('apple-touch-icon.png', 180, 0.0, 0.90),
]

if __name__ == '__main__':
    for name, size, corner, art in ICONS:
        out = f'web/public/{name}'
        draw(size, corner=corner, art=art).save(out, optimize=True)
        print(f'wrote {out} ({size}px)')
