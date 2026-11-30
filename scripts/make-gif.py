"""把 record-demo.mjs 抓的帧合成 GIF，压到体积可接受的程度。"""

import glob
import os
import sys

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
frames_dir = os.path.join(ROOT, 'docs', 'screens', 'frames')
out_path = os.path.join(ROOT, 'docs', 'screens', 'demo.gif')
width = int(sys.argv[1]) if len(sys.argv) > 1 else 900
duration = int(sys.argv[2]) if len(sys.argv) > 2 else 700

paths = sorted(glob.glob(os.path.join(frames_dir, 'f*.png')))
if not paths:
    raise SystemExit('no frames found; run scripts/record-demo.mjs first')

images = []
for p in paths:
    im = Image.open(p).convert('RGB')
    h = int(im.height * width / im.width)
    im = im.resize((width, h), Image.LANCZOS)
    # 256 色调色板，先做自适应量化
    images.append(im.quantize(colors=256, method=Image.MEDIANCUT, dither=Image.FLOYDSTEINBERG))

images[0].save(
    out_path,
    save_all=True,
    append_images=images[1:],
    duration=duration,
    loop=0,
    optimize=True,
    disposal=2,
)

size_kb = round(os.path.getsize(out_path) / 1024)
print(f'{out_path} frames={len(images)} {width}px {duration}ms/frame {size_kb} KB')
