"""Print-ready install card: 5x7 in at 300 dpi, plus a letter-size sheet with crop marks."""
import io, segno
from PIL import Image, ImageDraw, ImageFont
URL = "https://petter-deer-camp.vercel.app"
DPI, W, H = 300, 1500, 2100
CREAM, FOREST, DARK, RUST, INK, MUTED = (244, 237, 219), (47, 75, 48), (28, 44, 29), (154, 74, 34), (43, 42, 34), (110, 102, 84)
F = lambda name, size: ImageFont.truetype(f"C:/Windows/Fonts/{name}", size)
title_f, ital_f, body_f, bold_f, small_f, num_f = F("palab.ttf", 112), F("palai.ttf", 66), F("pala.ttf", 50), F("palab.ttf", 50), F("pala.ttf", 38), F("palab.ttf", 46)

card = Image.new("RGB", (W, H), CREAM); d = ImageDraw.Draw(card)
d.rectangle([40, 40, W - 41, H - 41], outline=FOREST, width=8)
d.rectangle([62, 62, W - 63, H - 63], outline=FOREST, width=2)

icon = Image.open("public/icons/icon-512.png").convert("RGBA").resize((260, 260), Image.LANCZOS)
mask = Image.new("L", icon.size, 0); ImageDraw.Draw(mask).rounded_rectangle([0, 0, 259, 259], radius=58, fill=255)
card.paste(icon, ((W - 260) // 2, 120), mask)
cx = lambda text, font, y, fill: d.text(((W - d.textlength(text, font=font)) / 2, y), text, font=font, fill=fill)
cx("Petter Deer Camp", title_f, 410, FOREST)
cx("Merry Christmas, Dad", ital_f, 548, RUST)

qr = segno.make(URL, error="h")
buf = io.BytesIO(); qr.save(buf, kind="png", scale=1, border=4, dark="#1c2c1d", light="#f4eddb"); buf.seek(0)  # 4-module quiet zone
q = Image.open(buf).convert("RGB"); QS = 620
q = q.resize((QS, QS), Image.NEAREST)
qx, qy = (W - QS) // 2, 670
d.rounded_rectangle([qx - 6, qy - 6, qx + QS + 6, qy + QS + 6], radius=28, fill=CREAM, outline=FOREST, width=4)
card.paste(q, (qx, qy))
cx("petter-deer-camp.vercel.app", body_f, qy + QS + 26, INK)

def share_icon(x, y, s=44):  # iOS share glyph: box with an up arrow
    w = max(3, s // 12)
    d.line([x + s * .3, y + s * .38, x + s * .12, y + s * .38, x + s * .12, y + s, x + s * .88, y + s, x + s * .88, y + s * .38, x + s * .7, y + s * .38], fill=FOREST, width=w, joint="curve")
    d.line([x + s / 2, y + s * .66, x + s / 2, y], fill=FOREST, width=w)
    d.line([x + s * .3, y + s * .2, x + s / 2, y, x + s * .7, y + s * .2], fill=FOREST, width=w, joint="curve")

steps = [
    [("Point the iPhone camera at the code,", body_f), ("then tap the link to open it in Safari.", body_f)],
    [("Tap ", body_f), ("SHARE", None), (" then ", body_f), ("Add to Home Screen", bold_f), (".", body_f)],
    [("Open the new antler icon and", body_f), ("enter the camp passcode below.", body_f)],
]
y = qy + QS + 120
for i, lines in enumerate(steps, 1):
    d.ellipse([170, y, 250, y + 80], fill=FOREST); n = str(i)
    d.text((210 - d.textlength(n, font=num_f) / 2, y + 12), n, font=num_f, fill=CREAM)
    if i == 2:
        x = 290
        for txt, f in lines:
            if f is None: share_icon(x + 4, y + 10); x += 60; continue
            d.text((x, y + 14), txt, font=f, fill=INK); x += d.textlength(txt, font=f)
        y += 108
    else:
        for k, (txt, f) in enumerate(lines): d.text((290, y + 14 + k * 62), txt, font=f, fill=INK)
        y += 148
y += 4
d.text((170, y + 20), "Camp passcode:", font=bold_f, fill=FOREST)
lx = 170 + d.textlength("Camp passcode:", font=bold_f) + 24
d.line([lx, y + 78, W - 170, y + 78], fill=MUTED, width=3)
print("passcode line y", y + 78, "| footer y", H - 128)
cx("Wind, stands and sightings for Petter Deer Camp", small_f, H - 128, MUTED)

card.save("private/print/install-card-5x7.pdf", resolution=DPI)
card.save("private/print/install-card-5x7.png", dpi=(DPI, DPI))

# letter sheet (8.5x11) with the card centred and crop marks for a home printer
LW, LH = int(8.5 * DPI), 11 * DPI
sheet = Image.new("RGB", (LW, LH), "white"); sd = ImageDraw.Draw(sheet)
ox, oy = (LW - W) // 2, (LH - H) // 2
sheet.paste(card, (ox, oy))
for (x, y) in [(ox, oy), (ox + W, oy), (ox, oy + H), (ox + W, oy + H)]:
    for dx in (-1, 1):
        pass
    sd.line([x - 90 if x == ox else x + 20, y, x - 20 if x == ox else x + 90, y], fill="black", width=2)
    sd.line([x, y - 90 if y == oy else y + 20, x, y - 20 if y == oy else y + 90], fill="black", width=2)
sd.text((ox, oy + H + 110), "Cut on the crop marks (5 x 7 in). Print at 100% / actual size on cardstock.", font=F("arial.ttf", 34), fill=(120, 120, 120))
sheet.save("private/print/install-card-letter.pdf", resolution=DPI)
print("done", card.size)
