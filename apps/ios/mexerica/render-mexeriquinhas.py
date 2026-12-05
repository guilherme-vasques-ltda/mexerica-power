#!/usr/bin/env python3
"""Writes the Mexeriquinha faces the phone apps show, one per art set.

Reads brand/assets/mexeriquinhas/<art>/256/livre-1.webp and writes
apps/ios/BotAvatars/BotAvatars.xcassets/mexeriquinha-<art>.imageset (PNG) and
apps/android/mexerica/assets/bot-avatars/mexeriquinha-<art>.webp (the WebP as is).
The art sets are those of packages/mexeriquinhas/src/catalog.json.
Run from the repository root: python3 apps/ios/mexerica/render-mexeriquinhas.py
"""
import json
import shutil
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[3]
ART = ROOT / "brand/assets/mexeriquinhas"
IOS = ROOT / "apps/ios/BotAvatars/BotAvatars.xcassets"
ANDROID = ROOT / "apps/android/mexerica/assets/bot-avatars"
FRAME = "256/livre-1.webp"

arts = json.loads((ROOT / "packages/mexeriquinhas/src/catalog.json").read_text())["arts"]
ANDROID.mkdir(parents=True, exist_ok=True)
for art in arts:
    source = ART / art / FRAME
    imageset = IOS / f"mexeriquinha-{art}.imageset"
    imageset.mkdir(parents=True, exist_ok=True)
    Image.open(source).convert("RGBA").save(imageset / f"mexeriquinha-{art}.png", optimize=True)
    contents = {
        "images": [{"filename": f"mexeriquinha-{art}.png", "idiom": "universal"}],
        "info": {"author": "xcode", "version": 1},
    }
    (imageset / "Contents.json").write_text(json.dumps(contents, indent=2) + "\n")
    shutil.copyfile(source, ANDROID / f"mexeriquinha-{art}.webp")
