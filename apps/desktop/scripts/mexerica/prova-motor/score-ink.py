import json
import sys
from pathlib import Path

from PIL import Image, ImageOps


def luma(rgb):
    def linear(value):
        srgb = value / 255
        return srgb / 12.92 if srgb <= 0.04045 else ((srgb + 0.055) / 1.055) ** 2.4

    red, green, blue = map(linear, rgb)
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue


def contrast(one, two):
    dark, light = sorted((luma(one), luma(two)))
    return (light + 0.05) / (dark + 0.05)


def evidence(directory, name):
    meta = json.loads((directory / f"{name}-ink.json").read_text())
    mark = next(mark for mark in meta["shapes"] if mark["op"] == "text")
    background = Image.open(directory / f"{name}-tela.png").convert("RGBA")
    ink = ImageOps.flip(Image.open(directory / f"{name}-ink.png").convert("RGBA"))
    assert ink.size == background.size
    x, y = (
        round((mark["point"][axis] - meta[display]) * meta["scale"])
        for axis, display in enumerate(("displayX", "displayY"))
    )
    text_rect = (
        max(0, x - 4),
        max(0, y - 4),
        min(ink.width, x + round(236 * meta["scale"])),
        min(ink.height, y + round(28 * meta["scale"])),
    )
    return background, ink, text_rect


def score(directory, name, foreground):
    background, ink, rectangle = evidence(directory, name)
    combined = Image.alpha_composite(background, ink)
    low_x, low_y, high_x, high_y = rectangle
    source_pixels = ink.load()
    photo_pixels = background.load()
    displayed = combined.load()

    def is_body(px):
        return px[3] >= 248 and all(abs(c - target) <= 14 for c, target in zip(px, foreground))

    halo = (255, 255, 255) if luma(foreground) < 0.3 else (27, 21, 17)

    def is_halo(px):
        return px[3] >= 135 and all(abs(c - target) <= 16 for c, target in zip(px, halo))

    core = [
        (x, y)
        for y in range(low_y, high_y)
        for x in range(low_x, high_x)
        if is_body(source_pixels[x, y])
    ]
    unassisted = [contrast(displayed[x, y][:3], photo_pixels[x, y][:3]) for x, y in core]
    edges = []
    for x, y in core:
        samples = []
        for dx, dy in ((1, 0), (0, 1), (-1, 0), (0, -1), (1, 1), (-1, -1), (-1, 1), (1, -1)):
            for offset in range(1, 5):
                a, b = x + dx * offset, y + dy * offset
                if not (low_x <= a < high_x and low_y <= b < high_y):
                    break
                neighbor = source_pixels[a, b]
                if is_body(neighbor):
                    break
                if is_halo(neighbor):
                    samples.append(contrast(displayed[x, y][:3], displayed[a, b][:3]))
                    break
        if samples:
            edges.extend(samples)
    combined.save(directory / f"{name}-composicao.png")
    return {
        "case": name,
        "solidGlyphPixels": len(core),
        "edgeSamples": len(edges),
        "minUnderlying": round(min(unassisted), 2) if unassisted else None,
        "minCoreToHalo": round(min(edges), 2) if edges else None,
        "method": "WCAG sRGB; opaque glyph and visible halo within four pixels. Raw minimum is over the underlying image.",
    }


if __name__ == "__main__":
    directory = Path(sys.argv[1])
    for arg in sys.argv[2:]:
        name, color = arg.split("=", maxsplit=1)
        foreground = bytes.fromhex(color)
        print(json.dumps(score(directory, name, foreground)))
