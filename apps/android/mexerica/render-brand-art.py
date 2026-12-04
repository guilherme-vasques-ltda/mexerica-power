#!/usr/bin/env python3
"""Renders the Mexerica launcher, picker and login art for the Android overlay.

Reads the art in brand/assets/logo and writes apps/android/mexerica/res. The
overlay replaces upstream resources of the same name in debug and release
builds (see app/build.gradle.kts); the upstream files stay as they are.
Run from the repository root: python3 apps/android/mexerica/render-brand-art.py
"""
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[3]
LOGO = ROOT / "brand/assets/logo"
OUT = Path(__file__).resolve().parent / "res"
SIZE = 432

ALTERNATES = {
    "b1": "icone-01-laranja-close", "b3": "icone-02-laranja-inteiro",
    "c1": "icone-03-laranja-degrade-feliz", "c2": "icone-04-verde-close", "c3": "icone-05-verde-piscando",
    "d1": "icone-06-creme-inteiro", "d2": "icone-07-branco-piscando", "d3": "icone-08-branco-close",
    "e1": "icone-09-escuro-inteiro", "e2": "icone-10-creme-close-feliz", "e3": "icone-11-gomo-laranja",
    "f1": "icone-12-gomo-creme", "f2": "icone-13-lima-close", "f3": "icone-14-limao-inteiro",
}


def save(image: Image.Image, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path, optimize=True)


def square(source: Path) -> Image.Image:
    return Image.open(source).convert("RGBA").resize((SIZE, SIZE), Image.LANCZOS)


nodpi = OUT / "drawable-nodpi"
master = square(LOGO / "05-icone-app/icone-mestre-1024.png").convert("RGB")
save(master, nodpi / "app_icon_b2.png")
save(square(LOGO / "05-icone-app/icone-mestre-1024.png"), nodpi / "nuphos_icon.png")
for key, name in ALTERNATES.items():
    save(square(LOGO / f"05-icone-app/opcoes/{name}.png"), nodpi / f"app_icon_{key}.png")

lockup = "02-logo-plana/png-pequeno-600px/mexerica-logo-{}-pequeno.png"
save(Image.open(LOGO / lockup.format("claro")).convert("RGBA"), nodpi / "nuphos_lockup.png")
save(Image.open(LOGO / lockup.format("escuro")).convert("RGBA"), OUT / "drawable-night-nodpi/nuphos_lockup.png")
