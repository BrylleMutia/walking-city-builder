"""Converts full-quality art (PNG) into the WebP files the app bundles.

    python scripts/art/to-webp.py art-src/booster/new-banner.png [more.png ...]

Each art-src/<path>.png becomes assets/<path>.webp: lossy WebP at quality 90
(alpha kept lossless), about 1/15 of the PNG's size with an average error near
1/255 per channel, which no one can see on a phone. Keep the PNG in art-src/
as the source for later edits; only the WebP is required by the app.
Needs Pillow (pip install pillow).
"""
import os
import sys

from PIL import Image

QUALITY = 90


def convert(src: str) -> None:
    rel = os.path.relpath(src, 'art-src')
    if rel.startswith('..'):
        raise SystemExit(f'{src}: put the original under art-src/ first')
    dst = os.path.join('assets', os.path.splitext(rel)[0] + '.webp')
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    im = Image.open(src)
    im.load()
    options = {'quality': QUALITY, 'method': 6}
    if im.mode == 'RGBA':
        options['alpha_quality'] = 100
    im.save(dst, 'WEBP', **options)
    print(f'{src} ({os.path.getsize(src) // 1024} KB) -> {dst} ({os.path.getsize(dst) // 1024} KB)')


if __name__ == '__main__':
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    for path in sys.argv[1:]:
        convert(path)
