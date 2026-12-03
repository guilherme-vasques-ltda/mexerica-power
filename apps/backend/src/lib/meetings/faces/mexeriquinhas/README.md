# Mexeriquinha faces for meetings

One JPEG per art set of `packages/mexeriquinhas/src/catalog.json` (`arts`): the face a Bot shows
as its camera tile in a call (`faceJpeg` in `../../meetings.ts`).

How each file was made:

- **Source:** `brand/assets/mexeriquinhas/<art>/256/livre-1.webp`, the first "free" frame at
  256x256 px, transparent.
- **Treatment:** upscaled to 440x440 px with Lanczos and centred, over its alpha, on a 1280x720
  canvas of `#F2F1EC` (the background of the upstream faces in `../`), so it sits at (420, 140).
  Saved as a progressive JPEG, quality 88.
- **Licence:** Apache-2.0, as the source art, under rule A of `brand/LICENCA-DA-ARTE.md`.

The command, run from the repository root with Python 3 and Pillow 13, reproduces the files byte
for byte:

```bash
python3 - <<'EOF'
import json
from PIL import Image

arts = json.load(open('packages/mexeriquinhas/src/catalog.json'))['arts']
for art in arts:
    face = Image.open(f'brand/assets/mexeriquinhas/{art}/256/livre-1.webp').convert('RGBA')
    face = face.resize((440, 440), Image.LANCZOS)
    tile = Image.new('RGB', (1280, 720), '#F2F1EC')
    tile.paste(face, (420, 140), face)
    tile.save(f'apps/backend/src/lib/meetings/faces/mexeriquinhas/{art}.jpg', 'JPEG',
              quality=88, progressive=True)
EOF
```
