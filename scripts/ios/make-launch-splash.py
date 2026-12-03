#!/usr/bin/env python3
"""Draw the iOS launch screen: the game's own light ice, and nothing older.

Until Build 43 the launch storyboard showed the 1024 px key art (the dark,
red-eyed wolf icon) at full screen for a second before the light blue app
appeared. On the phone that read as the previous opening flashing past, and
the user asked for it to be removed (12-03).

The replacement is the same light ice the app opens with — the loading screen's
#eafaff -> #cfeaff gradient — with the current ICE WOLF wordmark (white ice,
red wolf, the same hard shadow the menu logo uses) in the middle, so the
hand-off splash -> loading -> opening never changes colour.

    python3 scripts/ios/make-launch-splash.py [out_dir]

Writes splash-2732x2732.jpg into the Splash imageset (all three variants the
Capacitor template ships point at it).
"""
import math
import os
import sys

from PIL import Image, ImageDraw, ImageFilter, ImageFont

SIZE = 2732
FONT = "/usr/share/fonts/truetype/liberation/LiberationSans-BoldItalic.ttf"

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.abspath(os.path.join(HERE, "..", "..", "ios", "App", "App", "Assets.xcassets", "Splash.imageset"))


def lerp(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def background():
    top = (244, 253, 255)
    bottom = (200, 236, 255)
    img = Image.new("RGB", (SIZE, SIZE), top)
    d = ImageDraw.Draw(img)
    for y in range(SIZE):
        d.line([(0, y), (SIZE, y)], fill=lerp(top, bottom, y / (SIZE - 1)))
    # A soft cold glow behind the wordmark, and a lighter cap at the top so the
    # screen never looks like one flat rectangle.
    glow = Image.new("L", (SIZE, SIZE), 0)
    g = ImageDraw.Draw(glow)
    r = int(SIZE * 0.34)
    g.ellipse([SIZE // 2 - r, int(SIZE * 0.42) - r, SIZE // 2 + r, int(SIZE * 0.42) + r], fill=120)
    glow = glow.filter(ImageFilter.GaussianBlur(SIZE // 12))
    img = Image.composite(Image.new("RGB", (SIZE, SIZE), (255, 255, 255)), img, glow.point(lambda v: int(v * 0.55)))

    # Sparse snow: small flat dots the same colour as the ice highlights.
    snow = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    sd = ImageDraw.Draw(snow)
    for i in range(90):
        x = int((math.sin(i * 12.9898) * 43758.5453 % 1) * SIZE)
        y = int((math.sin(i * 78.233) * 12345.6789 % 1) * SIZE)
        rad = 3 if i % 3 else 5
        sd.ellipse([x - rad, y - rad, x + rad, y + rad], fill=(255, 255, 255, 120))
    img = Image.alpha_composite(img.convert("RGBA"), snow).convert("RGB")
    return img


def wordmark(img):
    draw = ImageDraw.Draw(img)
    size = 300
    font = ImageFont.truetype(FONT, size)
    while True:
        ice = draw.textbbox((0, 0), "ICE", font=font)
        wolf = draw.textbbox((0, 0), "WOLF", font=font)
        gap = int(size * 0.10)
        total = (ice[2] - ice[0]) + gap + (wolf[2] - wolf[0])
        # The storyboard fills the screen (scaleAspectFill). A phone held in
        # portrait at launch sees only the middle ~46% of this square, so the
        # wordmark has to live inside that strip — landscape sees all of it.
        if total <= SIZE * 0.44:
            break
        size -= 6
        font = ImageFont.truetype(FONT, size)

    x0 = (SIZE - total) // 2
    base_y = int(SIZE * 0.47)
    # The same skew the CSS logo uses.
    skew = -0.06

    def sheared(bbox, dx):
        # Draw text into a sheared layer so both words lean together.
        layer = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
        return layer, bbox

    def text_at(d, xy, text, fill, font=font):
        d.text(xy, text, font=font, fill=fill)

    # A sheared canvas for both words: rotate-free shear keeps the letterforms
    # crisp at 2732 px.
    layer = Image.new("RGBA", (SIZE * 2, SIZE), (0, 0, 0, 0))
    ld = ImageDraw.Draw(layer)

    def draw_pair(dx, dy, color, text_dx=0):
        ld.text((x0 + dx + text_dx, base_y + dy), "ICE", font=font, fill=color)
        ld.text((x0 + (ice[2] - ice[0]) + gap + dx + text_dx, base_y + dy), "WOLF", font=font, fill=color)

    # The menu logo's own recipe (styles.css .logo): a deep 3D edge under a
    # light one, then the letter colour. ICE is the deep blue the home screen
    # uses, WOLF the same red.
    wolf_x = x0 + (ice[2] - ice[0]) + gap
    ld.text((wolf_x, base_y + 32), "WOLF", font=font, fill=(150, 26, 52, 255))
    ld.text((wolf_x, base_y + 13), "WOLF", font=font, fill=(255, 179, 189, 255))
    ld.text((wolf_x, base_y), "WOLF", font=font, fill=(255, 90, 110, 255))
    ld.text((x0, base_y + 32), "ICE", font=font, fill=(6, 79, 112, 255))
    ld.text((x0, base_y + 13), "ICE", font=font, fill=(217, 244, 255, 255))
    ld.text((x0, base_y), "ICE", font=font, fill=(11, 127, 174, 255))

    # Shear: x' = x + skew * y around the wordmark's baseline.
    def shear(im):
        out = Image.new("RGBA", im.size, (0, 0, 0, 0))
        for y in range(im.size[1]):
            off = int(skew * (y - base_y))
            row = im.crop((0, y, im.size[0], y + 1))
            out.paste(row, (off, y))
        return out

    layer = shear(layer).crop((0, 0, SIZE, SIZE))
    img = Image.alpha_composite(img.convert("RGBA"), layer).convert("RGB")
    return img


def main():
    out_dir = sys.argv[1] if len(sys.argv) > 1 else ASSETS
    img = background()
    img = wordmark(img)
    os.makedirs(out_dir, exist_ok=True)
    for name in ("splash-2732x2732.jpg", "splash-2732x2732-1.jpg", "splash-2732x2732-2.jpg"):
        img.save(os.path.join(out_dir, name), "JPEG", quality=92, optimize=True)
    print(f"wrote {out_dir}/splash-2732x2732.jpg ({os.path.getsize(os.path.join(out_dir, 'splash-2732x2732.jpg'))} bytes)")


if __name__ == "__main__":
    main()
