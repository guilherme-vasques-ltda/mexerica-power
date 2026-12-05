#!/usr/bin/env python3
"""Writes the iOS Home Screen icons, their picker previews and the Live Activity copies from brand/.

A and B2 (the primary icon) are the app icon; B1 to F3 are the options in
brand/assets/logo/05-icone-app/opcoes/, in the order the Android app uses
(apps/android/mexerica/render-brand-art.py). An option is a rounded tile: its tile is
cropped and squared off with its own background, since iOS rounds the corners itself.
Run from the repository root: python3 apps/ios/mexerica/render-app-icons.py
"""
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[3]
ICONS = ROOT / "brand/assets/logo/05-icone-app"
APP = ROOT / "apps/ios/nuphos-ios/Assets.xcassets"
WIDGETS = ROOT / "apps/ios/NuphosWidgets/Assets.xcassets"

OPTIONS = {
    "B1": "icone-01-laranja-close", "B3": "icone-02-laranja-inteiro",
    "C1": "icone-03-laranja-degrade-feliz", "C2": "icone-04-verde-close", "C3": "icone-05-verde-piscando",
    "D1": "icone-06-creme-inteiro", "D2": "icone-07-branco-piscando", "D3": "icone-08-branco-close",
    "E1": "icone-09-escuro-inteiro", "E2": "icone-10-creme-close-feliz", "E3": "icone-11-gomo-laranja",
    "F1": "icone-12-gomo-creme", "F2": "icone-13-lima-close", "F3": "icone-14-limao-inteiro",
}


def tile(name: str) -> Image.Image:
    image = Image.open(ICONS / "opcoes" / f"{name}.png").convert("RGBA")
    image = image.crop(image.getchannel("A").getbbox())
    background = Image.new("RGBA", image.size, image.getpixel((image.width // 2, 1)))
    return Image.alpha_composite(background, image).convert("RGB")


def save(image: Image.Image, side: int, path: Path) -> None:
    image.resize((side, side), Image.LANCZOS).save(path, optimize=True)


master = Image.open(ICONS / "ios/icone-ios-1024.png").convert("RGB")
icons = {"A": master, "B2": master} | {key: tile(name) for key, name in OPTIONS.items()}
for key, image in icons.items():
    if key != "B2":
        save(image, 1024, APP / f"AppIcon-{key}.appiconset/icon-1024.png")
    save(image, 180, APP / f"AppIconPreview/AppIconPreview-{key}.imageset/preview.png")
    save(image, 96, WIDGETS / f"LiveActivityIcon-{key}.imageset/icon.png")
