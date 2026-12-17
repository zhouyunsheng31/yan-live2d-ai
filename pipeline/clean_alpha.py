#!/usr/bin/env python3
"""Clean the soft alpha halo from a transparent character illustration.

LumiMotion-Atelier expects a crisp transparent PNG. GPT-image transparent
outputs often carry a faint full-canvas haze (alpha 1..9), so we drop
alpha < 10 and stretch 10..244 -> 0..255. Also reports corner background
samples so the pipeline can flag an image that came back opaque.
"""
import json
import sys
from PIL import Image
import numpy as np


def main(src: str, dst: str) -> None:
    im = Image.open(src).convert("RGBA")
    arr = np.array(im)
    alpha = arr[:, :, 3]
    corners = [
        int(alpha[0, 0]),
        int(alpha[0, -1]),
        int(alpha[-1, 0]),
        int(alpha[-1, -1]),
    ]
    new_alpha = np.clip((alpha.astype(np.float32) - 10.0) * (255.0 / 234.0), 0, 255)
    new_alpha[alpha < 10] = 0
    arr[:, :, 3] = new_alpha.astype(np.uint8)
    out = Image.fromarray(arr, "RGBA")
    out.save(dst, "PNG", optimize=True)
    ys, xs = np.where(new_alpha > 16)
    bbox = (
        [int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())]
        if len(xs)
        else None
    )
    stats = {
        "src": src,
        "dst": dst,
        "size": list(im.size),
        "cornerAlpha": corners,
        "opaqueCorners": sum(1 for c in corners if c > 200),
        "bbox": bbox,
        "opaqueRatio": round(float((new_alpha > 16).mean()), 4),
    }
    print(json.dumps(stats, ensure_ascii=False))


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("usage: clean_alpha.py <src.png> <dst.png>")
    main(sys.argv[1], sys.argv[2])
