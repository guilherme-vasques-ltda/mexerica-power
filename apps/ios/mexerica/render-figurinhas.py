#!/usr/bin/env python3
"""Writes the bot stickers the phone apps draw, five moods per art set.

Reads brand/assets/figurinhas/<art>/<mood>.png (512 px) and writes, at 384 px,
apps/ios/nuphos-ios/Mexerica/Reactions/Figurinhas.xcassets/figurinha-<art>-<mood>.imageset (PNG)
and apps/android/mexerica/assets/figurinhas/<art>/<mood>.webp. The iOS PNG has a 256-colour palette,
which keeps the art and a quarter of the size.
The art sets are those of packages/mexeriquinhas/src/catalog.json.
Run from the repository root: python3 apps/ios/mexerica/render-figurinhas.py
"""
import json
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[3]
SOURCE = ROOT / "brand/assets/figurinhas"
IOS = ROOT / "apps/ios/nuphos-ios/Mexerica/Reactions/Figurinhas.xcassets"
ANDROID = ROOT / "apps/android/mexerica/assets/figurinhas"
MOODS = ["comemorar", "combinado", "pensando", "uau", "acenar"]
SIDE = 384

arts = json.loads((ROOT / "packages/mexeriquinhas/src/catalog.json").read_text())["arts"]
IOS.mkdir(parents=True, exist_ok=True)
(IOS / "Contents.json").write_text(json.dumps({"info": {"author": "xcode", "version": 1}}, indent=2) + "\n")
for art in arts:
    for mood in MOODS:
        image = Image.open(SOURCE / art / f"{mood}.png").convert("RGBA").resize((SIDE, SIDE), Image.LANCZOS)
        name = f"figurinha-{art}-{mood}"
        imageset = IOS / f"{name}.imageset"
        imageset.mkdir(parents=True, exist_ok=True)
        image.quantize(256, method=Image.FASTOCTREE).save(imageset / f"{name}.png", optimize=True)
        contents = {
            "images": [{"filename": f"{name}.png", "idiom": "universal"}],
            "info": {"author": "xcode", "version": 1},
        }
        (imageset / "Contents.json").write_text(json.dumps(contents, indent=2) + "\n")
        (ANDROID / art).mkdir(parents=True, exist_ok=True)
        image.save(ANDROID / art / f"{mood}.webp", quality=90, method=6)
