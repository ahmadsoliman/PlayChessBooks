# SPDX-License-Identifier: GPL-3.0-or-later
"""Makes the logo and app icon files in frontend/public from the pictures in brand/source.

    python3 brand/make_assets.py        (needs Pillow, numpy and scipy)

Cuts each logo out of its plain background, crops it, and writes:
  public/brand/logo-{light,dark}.webp    header and footer mark (light and dark theme)
  public/brand/logo-wordmark.webp       book + "PLAY CHESS BOOKS .site", for pages and cards
  public/icons/icon-{192,512}.png       app icons (manifest "any")
  public/icons/maskable-512.png         Android adaptive icon, book inside the safe circle
  public/icons/apple-touch-icon.png     iOS home screen (180, no transparency)
The favicon is drawn by hand in brand/favicon.svg (the photo-like logo is a blur at 16 px).
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage

ROOT = Path(__file__).resolve().parent
SRC = ROOT / 'source'
PUBLIC = ROOT.parent / 'frontend' / 'public'
PAPER = (236, 239, 245)  # --canvas, light theme


def cut(path: Path, bg: tuple[int, int, int], tol: int, keep_all: bool = False) -> Image.Image:
    """The picture with its background (the part joined to the edges) made transparent."""
    rgb = np.array(Image.open(path).convert('RGB'))
    near = np.abs(rgb.astype(np.int16) - np.array(bg)).max(axis=2) <= tol
    lab, _ = ndimage.label(near)
    edge = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
    fg = ~np.isin(lab, edge[edge != 0])
    fg = ndimage.binary_fill_holes(fg)
    lab, n = ndimage.label(fg)
    sizes = ndimage.sum(fg, lab, range(1, n + 1))
    if keep_all:  # letters are separate shapes; drop only specks of JPEG noise
        fg = np.isin(lab, [i + 1 for i, s in enumerate(sizes) if s >= 12])
    else:
        fg = lab == int(np.argmax(sizes)) + 1
    alpha = Image.fromarray((fg * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.6))
    im = Image.fromarray(rgb).convert('RGBA')
    im.putalpha(alpha)
    return im.crop(im.getbbox())


def fit(im: Image.Image, width: int) -> Image.Image:
    return im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)


def on_square(mark: Image.Image, size: int, mark_width: int, bg, radius: int = 0) -> Image.Image:
    out = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    plate = Image.new('RGBA', (size, size), bg + (255,))
    mask = Image.new('L', (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, size - 1, size - 1), radius, fill=255)
    out.paste(plate, (0, 0), mask)
    m = fit(mark, mark_width)
    out.alpha_composite(m, ((size - m.width) // 2, (size - m.height) // 2 + size // 64))
    return out


def save_png(im: Image.Image, path: Path) -> None:
    # The logo is nearly all greys: 256 colours look the same and are a fraction of the size.
    im.quantize(256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE).save(path, optimize=True)


def main() -> None:
    light = cut(SRC / 'logo-light.png', (255, 255, 255), 14)
    dark = cut(SRC / 'logo-dark.png', (0, 0, 0), 40)
    word = cut(SRC / 'logo-wordmark.jpg', (255, 255, 255), 24, keep_all=True)

    (PUBLIC / 'brand').mkdir(exist_ok=True)
    fit(light, 400).save(PUBLIC / 'brand' / 'logo-light.webp', quality=90, method=6)
    fit(dark, 400).save(PUBLIC / 'brand' / 'logo-dark.webp', quality=90, method=6)
    fit(word, 760).save(PUBLIC / 'brand' / 'logo-wordmark.webp', quality=90, method=6)

    icons = PUBLIC / 'icons'
    for size in (192, 512):
        save_png(on_square(light, size, round(size * 0.86), PAPER, round(size * 0.22)), icons / f'icon-{size}.png')
    # Android crops maskable icons to a circle of 80% of the side: the book fits inside it.
    save_png(on_square(light, 512, 318, PAPER), icons / 'maskable-512.png')
    save_png(on_square(light, 180, 156, PAPER).convert('RGB'), icons / 'apple-touch-icon.png')


if __name__ == '__main__':
    main()
