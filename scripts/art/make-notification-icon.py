"""Draws the Android notification icon: assets/notification-icon.png.

Android paints a notification's small icon as a single-colour silhouette (only its alpha
counts) at 24 dp in the status bar, so it must be a bold white shape on transparency,
not the launcher art. This uses the `shoe-print` glyph of Material Design Icons (the
steps icon on Home), from the font @expo/vector-icons already ships.

Run from the project root:  python scripts/art/make-notification-icon.py
Needs Pillow. Re-running it writes the same file.
"""

import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
VENDOR = ROOT / "node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons"
FONT = VENDOR / "Fonts/MaterialCommunityIcons.ttf"
GLYPHS = VENDOR / "glyphmaps/MaterialCommunityIcons.json"
OUT = ROOT / "assets/notification-icon.png"

SIZE = 96  # xxxhdpi of a 24 dp icon, the size expo-notifications asks for
PAD = 4  # Material's notification icons keep ~1 dp clear on each side
SUPERSAMPLE = 8


def main() -> None:
    code = json.loads(GLYPHS.read_text(encoding="utf-8"))["shoe-print"]
    big = SIZE * SUPERSAMPLE
    font = ImageFont.truetype(str(FONT), big)
    mask = Image.new("L", (big * 2, big * 2), 0)
    ImageDraw.Draw(mask).text((big // 2, big // 2), chr(code), font=font, fill=255)
    mask = mask.crop(mask.getbbox())

    # Fit the glyph inside the padded square, centred, then scale down smoothly.
    inner = (SIZE - 2 * PAD) * SUPERSAMPLE
    scale = inner / max(mask.size)
    mask = mask.resize((round(mask.width * scale), round(mask.height * scale)), Image.LANCZOS)
    canvas = Image.new("L", (big, big), 0)
    canvas.paste(mask, ((big - mask.width) // 2, (big - mask.height) // 2))
    alpha = canvas.resize((SIZE, SIZE), Image.LANCZOS)

    icon = Image.new("RGBA", (SIZE, SIZE), (255, 255, 255, 0))
    icon.putalpha(alpha)
    icon.save(OUT, optimize=True)
    print(f"wrote {OUT.relative_to(ROOT)} ({SIZE}x{SIZE})")


if __name__ == "__main__":
    main()
