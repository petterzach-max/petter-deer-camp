"""Draw a labelled pixel grid on an image crop to read coordinates by eye."""
import sys
from PIL import Image, ImageDraw, ImageFont
src, out, x0, y0, x1, y1, step = sys.argv[1], sys.argv[2], *map(int, sys.argv[3:8])
scale = float(sys.argv[8]) if len(sys.argv) > 8 else 1.0
im = Image.open(src).convert("RGB").crop((x0, y0, x1, y1))
im = im.resize((int(im.width * scale), int(im.height * scale)))
d = ImageDraw.Draw(im)
try: f = ImageFont.truetype("arial.ttf", 14)
except Exception: f = None
for gx in range((x0 // step + 1) * step, x1, step):
    X = (gx - x0) * scale; d.line([(X, 0), (X, im.height)], fill=(255, 0, 0), width=1); d.text((X + 2, 2), str(gx), fill=(255, 255, 0), font=f)
for gy in range((y0 // step + 1) * step, y1, step):
    Y = (gy - y0) * scale; d.line([(0, Y), (im.width, Y)], fill=(255, 0, 0), width=1); d.text((2, Y + 2), str(gy), fill=(255, 255, 0), font=f)
im.save(out, quality=88)
