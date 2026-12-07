#!/usr/bin/env python3
"""Generate Sahil Drive role icons (rider/captain/admin): adaptive foreground,
legacy + round launcher icons, background color, and splash screens."""
import math, os, sys
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROLES = {
    "rider":   {"accent": (46, 204, 143), "deep": (11, 115, 80),  "name": "Sahil Rider"},
    "captain": {"accent": (240, 185, 74), "deep": (150, 105, 25), "name": "Sahil Captain"},
    "admin":   {"accent": (143, 182, 217), "deep": (60, 95, 130), "name": "Sahil Admin"},
}
INK = (13, 31, 24)        # brand ink, dark green-black
TILE = (11, 26, 20)       # tile base
S = 4                     # supersample factor
M = 1024 * S              # master canvas

def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))

def rounded_mask(size, radius):
    m = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(m)
    d.rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=255)
    return m

def tile_base(accent):
    """Dark tile with soft radial glow of the accent at upper area."""
    base = Image.new("RGB", (M, M), TILE)
    glow = Image.new("L", (M, M), 0)
    gd = ImageDraw.Draw(glow)
    cx, cy, r = M // 2, int(M * 0.36), int(M * 0.55)
    gd.ellipse([cx - r, cy - r, cx + r, cy + r], fill=90)
    glow = glow.filter(ImageFilter.GaussianBlur(M // 6))
    tint = Image.new("RGB", (M, M), lerp(TILE, accent, 0.45))
    return Image.composite(tint, base, glow)

def draw_car(d, cx, cy, w, color, wheel_color):
    """Minimal sedan glyph centered at (cx, cy), width w."""
    u = w / 100.0
    body_y0, body_y1 = cy - 6 * u, cy + 22 * u
    d.rounded_rectangle([cx - 50 * u, body_y0, cx + 50 * u, body_y1], radius=9 * u, fill=color)
    # cabin
    cab = [(cx - 26 * u, body_y0 + 2 * u), (cx - 16 * u, cy - 26 * u),
           (cx + 18 * u, cy - 26 * u), (cx + 30 * u, body_y0 + 2 * u)]
    d.polygon(cab, fill=color)
    # windows (cut-outs in tile-dark tone)
    win = lerp(color, (0, 0, 0), 0.55)
    d.polygon([(cx - 20 * u, body_y0 - 1 * u), (cx - 13 * u, cy - 21 * u),
               (cx - 1 * u, cy - 21 * u), (cx - 1 * u, body_y0 - 1 * u)], fill=win)
    d.polygon([(cx + 4 * u, body_y0 - 1 * u), (cx + 4 * u, cy - 21 * u),
               (cx + 15 * u, cy - 21 * u), (cx + 24 * u, body_y0 - 1 * u)], fill=win)
    # wheels
    for wx in (cx - 27 * u, cx + 27 * u):
        wy = body_y1
        d.ellipse([wx - 11 * u, wy - 11 * u, wx + 11 * u, wy + 11 * u], fill=wheel_color)
        d.ellipse([wx - 4.5 * u, wy - 4.5 * u, wx + 4.5 * u, wy + 4.5 * u], fill=lerp(wheel_color, (255, 255, 255), 0.25))

def badge_glyph(d, cx, cy, r, role, fg):
    """Role emblem drawn inside badge circle at (cx, cy), radius r."""
    if role == "rider":  # map pin
        d.ellipse([cx - 0.52 * r, cy - 0.75 * r, cx + 0.52 * r, cy + 0.29 * r], fill=fg)
        d.polygon([(cx - 0.34 * r, cy + 0.12 * r), (cx + 0.34 * r, cy + 0.12 * r), (cx, cy + 0.78 * r)], fill=fg)
        d.ellipse([cx - 0.2 * r, cy - 0.43 * r, cx + 0.2 * r, cy - 0.03 * r], fill=TILE)
    elif role == "captain":  # steering wheel
        d.ellipse([cx - 0.72 * r, cy - 0.72 * r, cx + 0.72 * r, cy + 0.72 * r], outline=fg, width=int(0.18 * r))
        d.ellipse([cx - 0.2 * r, cy - 0.2 * r, cx + 0.2 * r, cy + 0.2 * r], fill=fg)
        for ang in (90, 210, 330):
            a = math.radians(ang)
            d.line([cx, cy, cx + 0.68 * r * math.cos(a), cy + 0.68 * r * math.sin(a)], fill=fg, width=int(0.14 * r))
    else:  # admin: shield + star
        pts = [(cx, cy - 0.75 * r), (cx + 0.6 * r, cy - 0.45 * r), (cx + 0.6 * r, cy + 0.15 * r),
               (cx, cy + 0.75 * r), (cx - 0.6 * r, cy + 0.15 * r), (cx - 0.6 * r, cy - 0.45 * r)]
        d.polygon(pts, fill=fg)
        # check mark
        d.line([cx - 0.28 * r, cy - 0.05 * r, cx - 0.06 * r, cy + 0.2 * r], fill=TILE, width=int(0.14 * r))
        d.line([cx - 0.06 * r, cy + 0.2 * r, cx + 0.32 * r, cy - 0.28 * r], fill=TILE, width=int(0.14 * r))

def master_icon(role, accent):
    img = tile_base(accent)
    d = ImageDraw.Draw(img)
    # subtle route line under the car
    lw = int(M * 0.018)
    d.arc([M * 0.18, M * 0.52, M * 0.82, M * 0.80], start=200, end=340, fill=lerp(accent, (255, 255, 255), 0.1), width=lw)
    draw_car(d, M // 2, int(M * 0.46), int(M * 0.52), lerp(accent, (255, 255, 255), 0.06), INK)
    # role badge, bottom-right
    br = int(M * 0.16)
    bx, by = int(M * 0.70), int(M * 0.72)
    d.ellipse([bx - br, by - br, bx + br, by + br], fill=INK)
    d.ellipse([bx - br, by - br, bx + br, by + br], outline=accent, width=int(M * 0.012))
    badge_glyph(d, bx, by, br * 0.72, role, accent)
    return img

def rounded(img, radius_frac=0.22):
    size = img.size[0]
    m = rounded_mask(size, int(size * radius_frac))
    out = Image.new("RGBA", img.size, (0, 0, 0, 0))
    out.paste(img, (0, 0), m)
    return out

def circular(img):
    size = img.size[0]
    m = Image.new("L", (size, size), 0)
    ImageDraw.Draw(m).ellipse([0, 0, size - 1, size - 1], fill=255)
    out = Image.new("RGBA", img.size, (0, 0, 0, 0))
    out.paste(img, (0, 0), m)
    return out

def splash(w, h, role, accent, name):
    img = Image.new("RGB", (w, h), INK)
    glow = Image.new("L", (w, h), 0)
    ImageDraw.Draw(glow).ellipse([w * 0.2, h * 0.18, w * 0.8, h * 0.62], fill=70)
    glow = glow.filter(ImageFilter.GaussianBlur(min(w, h) // 5))
    img = Image.composite(Image.new("RGB", (w, h), lerp(INK, accent, 0.35)), img, glow)
    tile = rounded(master_icon(role, accent).resize((1024, 1024), Image.LANCZOS), 0.22)
    ts = int(min(w, h) * 0.34)
    tile = tile.resize((ts, ts), Image.LANCZOS)
    img.paste(tile, ((w - ts) // 2, int(h * 0.5 - ts * 0.72)), tile)
    try:
        f = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", int(min(w, h) * 0.055))
        d = ImageDraw.Draw(img)
        tw = d.textlength(name, font=f)
        d.text(((w - tw) / 2, int(h * 0.5 + ts * 0.42)), name, font=f, fill=(235, 245, 240))
    except Exception:
        pass
    return img

MIPMAP = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
FG = {"mdpi": 108, "hdpi": 162, "xhdpi": 216, "xxhdpi": 324, "xxxhdpi": 432}
SPLASH = {"drawable": (480, 320), "drawable-port-mdpi": (320, 480), "drawable-port-hdpi": (480, 800),
          "drawable-port-xhdpi": (720, 1280), "drawable-port-xxhdpi": (960, 1600), "drawable-port-xxxhdpi": (1280, 1920),
          "drawable-land-mdpi": (480, 320), "drawable-land-hdpi": (800, 480), "drawable-land-xhdpi": (1280, 720),
          "drawable-land-xxhdpi": (1600, 960), "drawable-land-xxxhdpi": (1920, 1280)}
BG_COLOR = "#0d1f18"

def main(out_root):
    for role, cfg in ROLES.items():
        accent = cfg["accent"]
        root = os.path.join(out_root, role)
        master = master_icon(role, accent)
        for dens, px in MIPMAP.items():
            os.makedirs(f"{root}/mipmap-{dens}", exist_ok=True)
            rounded(master, 0.22).resize((px * S, px * S), Image.LANCZOS).resize((px, px), Image.LANCZOS).save(f"{root}/mipmap-{dens}/ic_launcher.png")
            circular(master).resize((px * S, px * S), Image.LANCZOS).resize((px, px), Image.LANCZOS).save(f"{root}/mipmap-{dens}/ic_launcher_round.png")
        # adaptive foreground: tile at ~74% inside transparent canvas (safe zone)
        for dens, px in FG.items():
            os.makedirs(f"{root}/mipmap-{dens}", exist_ok=True)
            fg = Image.new("RGBA", (px * S, px * S), (0, 0, 0, 0))
            tile = rounded(master, 0.22).resize((int(px * 0.74) * S, int(px * 0.74) * S), Image.LANCZOS)
            off = (px * S - tile.size[0]) // 2
            fg.paste(tile, (off, off), tile)
            fg.resize((px, px), Image.LANCZOS).save(f"{root}/mipmap-{dens}/ic_launcher_foreground.png")
        for d, (w, h) in SPLASH.items():
            os.makedirs(f"{root}/{d}", exist_ok=True)
            splash(w, h, role, accent, cfg["name"]).save(f"{root}/{d}/splash.png")
        os.makedirs(f"{root}/values", exist_ok=True)
        with open(f"{root}/values/ic_launcher_background.xml", "w") as f:
            f.write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">' + BG_COLOR + '</color>\n</resources>\n')
        # preview render for reporting
        master.resize((512, 512), Image.LANCZOS).save(f"{root}/preview.png")
        print(role, "done")

if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser("~/w/review/assets-icons"))
