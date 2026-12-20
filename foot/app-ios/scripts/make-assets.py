"""Icône d'application (1024 px, sans transparence) et image de l'écran de
lancement (2732 px, motif centré, fond sombre) de Couloir Gauche.

Motif original : terrain en perspective, couloir gauche lumineux, ballon et
trajectoire. Usage : python3 scripts/make-assets.py (Pillow requis).
"""
import os
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
XC = os.path.join(HERE, '..', 'ios', 'App', 'App', 'Assets.xcassets')
NIGHT = (11, 17, 27)
LIME = (200, 245, 60)


def emblem(S, pad):
    """Emblème carré S×S sur fond nuit (dessin en sur-échantillonnage)."""
    im = Image.new('RGB', (S, S), NIGHT)
    # Halo de projecteur
    glow = Image.new('L', (S, S), 0)
    ImageDraw.Draw(glow).ellipse([S * 0.1, -S * 0.25, S * 0.9, S * 0.55], fill=70)
    glow = glow.filter(ImageFilter.GaussianBlur(S * 0.08))
    im = Image.composite(Image.new('RGB', (S, S), (40, 70, 120)), im, glow)
    d = ImageDraw.Draw(im)
    top, bot = S * 0.34, S - pad
    tl, tr, bl, br = S * 0.31, S * 0.69, pad, S - pad
    n = 7
    xat = lambda y, a, b: a + (b - a) * (y - top) / (bot - top)
    for i in range(n):
        y0 = top + (bot - top) * i / n
        y1 = top + (bot - top) * (i + 1) / n
        col = (36, 146, 82) if i % 2 == 0 else (45, 166, 93)
        d.polygon([(xat(y0, tl, bl), y0), (xat(y0, tr, br), y0), (xat(y1, tr, br), y1), (xat(y1, tl, bl), y1)], fill=col)
    lw = max(2, S // 110)
    d.line([(tl, top), (tr, top), (br, bot), (bl, bot), (tl, top)], fill=(236, 246, 239), width=lw, joint='curve')
    mid_t, mid_b = (tl + tr) / 2, (bl + br) / 2
    d.line([(xat(top + (bot - top) * 0.55, tl, bl), top + (bot - top) * 0.55), (xat(top + (bot - top) * 0.55, tr, br), top + (bot - top) * 0.55)], fill=(236, 246, 239), width=lw)
    # Couloir gauche
    d.polygon([(tl, top), (tl + S * 0.06, top), (bl + S * 0.15, bot), (bl, bot)], fill=LIME)
    # Trajectoire et ballon
    d.arc([S * 0.2, S * 0.14, S * 0.7, S * 0.86], 196, 292, fill=(255, 226, 122), width=lw * 2)
    cx, cy, r = S * 0.64, S * 0.235, S * 0.085
    d.ellipse([cx - r + S * 0.01, cy - r + S * 0.012, cx + r + S * 0.01, cy + r + S * 0.012], fill=(5, 8, 14))
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(248, 248, 248), outline=NIGHT, width=lw)
    d.regular_polygon((cx, cy, r * 0.42), 5, fill=NIGHT)
    for k in range(5):
        import math
        a = -math.pi / 2 + k * 2 * math.pi / 5
        d.line([(cx + math.cos(a) * r * 0.42, cy + math.sin(a) * r * 0.42), (cx + math.cos(a) * r * 0.95, cy + math.sin(a) * r * 0.95)], fill=NIGHT, width=max(1, lw // 2))
    return im


def app_icon():
    S = 4096
    im = emblem(S, S * 0.09).resize((1024, 1024), Image.LANCZOS)
    p = os.path.join(XC, 'AppIcon.appiconset', 'AppIcon-512@2x.png')
    im.save(p, optimize=True)
    return p


def splash():
    W = 2732
    im = Image.new('RGB', (W, W), NIGHT)
    e = emblem(2400, 2400 * 0.1).resize((620, 620), Image.LANCZOS)
    # Masque arrondi pour l'emblème
    m = Image.new('L', (620, 620), 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, 619, 619], radius=130, fill=255)
    im.paste(e, ((W - 620) // 2, (W - 620) // 2 - 40), m)
    try:
        from PIL import ImageFont
        f = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 96)
        d = ImageDraw.Draw(im)
        t = 'COULOIR GAUCHE'
        w = d.textlength(t, font=f)
        d.text(((W - w) / 2, (W + 620) // 2 - 40 + 50), t, font=f, fill=(236, 242, 248))
    except OSError:
        pass  # police absente : emblème seul
    out = []
    for name in ['splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png']:
        p = os.path.join(XC, 'Splash.imageset', name)
        im.save(p, optimize=True)
        out.append(p)
    return out


if __name__ == '__main__':
    print(app_icon())
    print(splash())
