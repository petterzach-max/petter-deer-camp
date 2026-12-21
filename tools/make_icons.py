"""Draw the home-screen icon: cream antlers over 'Petter' in script on forest green."""
import sys, math
from PIL import Image, ImageDraw, ImageFont, ImageFilter
GREEN, CREAM, SHADOW = (47, 75, 48), (244, 237, 219), (30, 48, 31)
FONT = sys.argv[1] if len(sys.argv) > 1 else "C:/Windows/Fonts/segoescb.ttf"

def bez(p0, p1, p2, p3, n=60):
    return [tuple((1-t)**3*a + 3*(1-t)**2*t*b + 3*(1-t)*t**2*c + t**3*d for a, b, c, d in zip(p0, p1, p2, p3)) for t in (i/n for i in range(n+1))]

def stroke(d, pts, w, col):
    for i in range(len(pts) - 1):
        d.line([pts[i], pts[i+1]], fill=col, width=int(w))
    for p in (pts[0], pts[-1]):
        d.ellipse([p[0]-w/2, p[1]-w/2, p[0]+w/2, p[1]+w/2], fill=col)
    for p in pts[1:-1:3]:
        d.ellipse([p[0]-w/2, p[1]-w/2, p[0]+w/2, p[1]+w/2], fill=col)

def tapered(d, pts, w0, w1, col):
    n = len(pts)
    for i in range(n - 1):
        w = w0 + (w1 - w0) * i / (n - 1)
        d.line([pts[i], pts[i+1]], fill=col, width=max(2, int(w)))
        p = pts[i]; d.ellipse([p[0]-w/2, p[1]-w/2, p[0]+w/2, p[1]+w/2], fill=col)
    p = pts[-1]; d.ellipse([p[0]-w1/2, p[1]-w1/2, p[0]+w1/2, p[1]+w1/2], fill=col)

def antler(d, col, mirror=False):
    S = 1024
    fx = (lambda x: S - x) if mirror else (lambda x: x)
    P = lambda x, y: (fx(x), y)
    inward = 1 if mirror else -1   # +x is inward for the left antler
    beam = bez(P(556, 575), P(735, 575), P(880, 430), P(790, 160), 80)
    tapered(d, beam, 46, 16, col)
    brow = bez(P(606, 566), P(612, 520), P(600, 470), P(585, 432), 30)
    tapered(d, brow, 30, 13, col)
    for t, ln in ((0.34, 190), (0.58, 205), (0.80, 140)):
        bx, by = beam[int(t * 80)]
        tip = (bx + inward * -1 * -28, by - ln)
        tine = bez((bx, by), (bx + inward * 6, by - ln * 0.35), (tip[0] - inward * 4, by - ln * 0.75), tip, 30)
        tapered(d, tine, 32, 12, col)
    d.ellipse([fx(556) - 32, 575 - 30, fx(556) + 32, 575 + 30], fill=col)

def render(size=1024, pad=0.0):
    S = 1024
    img = Image.new("RGB", (S, S), GREEN)
    sh = Image.new("L", (S, S), 0); dsh = ImageDraw.Draw(sh)
    lay = Image.new("RGBA", (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(lay)
    for m in (False, True):
        antler(d, CREAM, m); antler(dsh, 255, m)
    f = ImageFont.truetype(FONT, 215)
    text = "Petter"
    bb = d.textbbox((0, 0), text, font=f)
    tx, ty = (S - (bb[2] - bb[0])) / 2 - bb[0], 650 - bb[1]
    d.text((tx, ty), text, font=f, fill=CREAM); dsh.text((tx, ty), text, font=f, fill=255)
    shadow = Image.new("RGBA", (S, S), SHADOW + (0,)); shadow.putalpha(sh.filter(ImageFilter.GaussianBlur(10)).point(lambda v: int(v * 0.6)))
    img.paste(shadow, (6, 10), shadow); img.paste(lay, (0, 0), lay)
    if pad:  # maskable: shrink art into the safe zone
        inner = img.resize((int(S * (1 - pad)),) * 2, Image.LANCZOS); img = Image.new("RGB", (S, S), GREEN); img.paste(inner, ((S - inner.width) // 2,) * 2)
    return img.resize((size, size), Image.LANCZOS)

if __name__ == "__main__":
    out = sys.argv[2] if len(sys.argv) > 2 else "public/icons"
    render(512).save(f"{out}/icon-512.png"); render(192).save(f"{out}/icon-192.png")
    render(180).save(f"{out}/apple-touch-icon.png"); render(512, pad=0.2).save(f"{out}/icon-maskable-512.png")
    # preview at true home-screen size next to big size
    big = render(360); small = render(60)
    prev = Image.new("RGB", (480, 380), (240, 240, 240)); prev.paste(big, (10, 10)); prev.paste(small, (395, 160))
    prev.save("private/icon_preview.png")
