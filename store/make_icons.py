"""Draws the PTW1 icons: a miniature of the face at 10:09.

    python3 store/make_icons.py

Writes the watch's menu icon (resources/images/menu_icon.png, plus a
black-and-white version) and the store icons (store/icon_144.png,
store/icon_80.png). Needs Pillow.
"""
import math
import os

from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SUPERSAMPLE = 8

BLACK = (0, 0, 0, 255)
WHITE = (255, 255, 255, 255)
ACCENT = (85, 170, 255, 255)  # GColorPictonBlue
CLEAR = (0, 0, 0, 0)


def point(c, angle_deg, dist):
    a = math.radians(angle_deg)
    return (c[0] + math.sin(a) * dist, c[1] - math.cos(a) * dist)


def capsule(d, a, b, width, fill):
    """A line with round ends."""
    d.line([a, b], fill=fill, width=max(1, round(width)))
    r = width / 2
    for p in (a, b):
        d.ellipse([p[0] - r, p[1] - r, p[0] + r, p[1] + r], fill=fill)


def face(size, *, all_ticks, hollow, minute_color, rounded_square):
    """The face drawn at `size` px, supersampled for smooth edges."""
    s = size * SUPERSAMPLE
    im = Image.new('RGBA', (s, s), CLEAR)
    d = ImageDraw.Draw(im)
    c = (s / 2, s / 2)
    if rounded_square:
        d.rounded_rectangle([0, 0, s - 1, s - 1], radius=s * 0.22, fill=BLACK)
        radius = s * 0.42
    else:
        d.ellipse([0, 0, s - 1, s - 1], fill=BLACK)
        radius = s * 0.47
    # Proportions follow the Classic look, in hundredths of the radius.
    u = radius / 100
    tick_len, tick_w = 20 * u, (8 if all_ticks else 12) * u
    for hour in range(12):
        if not all_ticks and hour % 3:
            continue
        a = hour * 30
        capsule(d, point(c, a, radius - tick_w / 2), point(c, a, radius - tick_len), tick_w, WHITE)
    minute_len = radius - tick_len - 6 * u
    hour_len = minute_len * 0.66
    body_start = 16 * u
    hour_a, minute_a = (10 + 9 / 60) * 30, 9 * 6
    # Hour hand: thin stem, then a body, hollow when there is room.
    hour_w = 22 * u
    capsule(d, c, point(c, hour_a, body_start), 5 * u, WHITE)
    capsule(d, point(c, hour_a, body_start), point(c, hour_a, hour_len), hour_w, WHITE)
    if hollow:
        inner = hour_w - 2 * 6 * u
        capsule(d, point(c, hour_a, body_start + 6 * u), point(c, hour_a, hour_len - 6 * u),
                inner, BLACK)
    minute_w = 15 * u
    capsule(d, c, point(c, minute_a, body_start), 5 * u, minute_color)
    capsule(d, point(c, minute_a, body_start), point(c, minute_a, minute_len), minute_w,
            minute_color)
    # Hub ring.
    hub = 9 * u
    d.ellipse([c[0] - hub, c[1] - hub, c[0] + hub, c[1] + hub], fill=WHITE)
    hole = 4.5 * u
    d.ellipse([c[0] - hole, c[1] - hole, c[0] + hole, c[1] + hole], fill=BLACK)
    return im.resize((size, size), Image.LANCZOS)


def main():
    images = os.path.join(ROOT, 'resources', 'images')
    os.makedirs(images, exist_ok=True)
    # The watch's menu icon is tiny: four ticks and solid hands read best.
    menu = dict(all_ticks=False, hollow=False, rounded_square=False)
    face(25, minute_color=ACCENT, **menu).save(os.path.join(images, 'menu_icon.png'))
    face(25, minute_color=WHITE, **menu).convert('LA').save(
        os.path.join(images, 'menu_icon~bw.png'))
    store = os.path.join(ROOT, 'store')
    for size in (144, 80):
        face(size, all_ticks=True, hollow=True, minute_color=ACCENT,
             rounded_square=True).save(os.path.join(store, 'icon_%d.png' % size))


if __name__ == '__main__':
    main()
