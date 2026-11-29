"""把一次 trace 的每步截图拼成一张带标签的长图，用于复盘和 README。"""

import glob
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
runs = sorted(glob.glob(os.path.join(ROOT, 'traces', 'task-*')), key=os.path.getmtime)
if len(sys.argv) > 1 and sys.argv[1] != 'latest':
    runs = [r for r in runs if sys.argv[1] in r]
if not runs:
    raise SystemExit('no trace found')
run = runs[-1]

with open(os.path.join(run, 'trace.jsonl'), encoding='utf-8') as fh:
    rows = [json.loads(line) for line in fh]

steps = [r for r in rows if r.get('evidenceFile')]
W, LABEL = 860, 40
font = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 20)

tiles = []
for row in steps:
    path = os.path.join(run, row['evidenceFile'])
    if not os.path.exists(path):
        continue
    im = Image.open(path).convert('RGB')
    im = im.resize((W, int(im.height * W / im.width)), Image.LANCZOS)
    tiles.append((row, im))

if not tiles:
    raise SystemExit('no screenshots in trace')

tile_h = max(t[1].height for t in tiles) + LABEL
cols = 2
row_count = (len(tiles) + cols - 1) // cols
sheet = Image.new(
    'RGB', (cols * W + (cols + 1) * 14, row_count * tile_h + (row_count + 1) * 14), (15, 17, 21)
)
draw = ImageDraw.Draw(sheet)

for i, (row, im) in enumerate(tiles):
    cx = 14 + (i % cols) * (W + 14)
    cy = 14 + (i // cols) * (tile_h + 14)
    draw.rectangle([cx, cy, cx + W, cy + LABEL - 6], fill=(28, 34, 44))
    label = '#{}  {}   {}'.format(row['index'], row['action'], row['summary'][:56])
    draw.text((cx + 10, cy + 8), label, font=font, fill=(200, 214, 235))
    sheet.paste(im, (cx, cy + LABEL))

out = os.path.join(ROOT, 'docs', 'screens', 'steps-{}.jpg'.format(os.path.basename(run)[-13:]))
sheet.save(out, quality=78, optimize=True)
print(out, sheet.size, round(os.path.getsize(out) / 1024), 'KB')
