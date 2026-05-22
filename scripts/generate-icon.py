#!/usr/bin/env python3
"""
Generate a macOS .icns file with the proper squircle (superellipse) mask.

macOS app icons must have the rounded-rectangle ("squircle") shape with
transparent pixels outside. This script:
1. Takes the source 1024x1024 icon PNG
2. Applies the macOS squircle mask
3. Generates all required sizes for iconutil
4. Builds the .icns file

Usage: python3 scripts/generate-icon.py
"""

import os
import subprocess
import sys
import math
from PIL import Image, ImageDraw

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(SCRIPT_DIR)
SOURCE_ICON = os.path.join(PROJECT_ROOT, "resources", "icons", "icon.png")
OUTPUT_ICNS = os.path.join(PROJECT_ROOT, "resources", "icons", "icon.icns")
ICONSET_DIR = os.path.join(PROJECT_ROOT, "resources", "icons", "icon.iconset")

# macOS icon sizes: (filename, size_px)
ICON_SIZES = [
    ("icon_16x16.png", 16),
    ("icon_16x16@2x.png", 32),
    ("icon_32x32.png", 32),
    ("icon_32x32@2x.png", 64),
    ("icon_128x128.png", 128),
    ("icon_128x128@2x.png", 256),
    ("icon_256x256.png", 256),
    ("icon_256x256@2x.png", 512),
    ("icon_512x512.png", 512),
    ("icon_512x512@2x.png", 1024),
]


def make_squircle_mask(size: int) -> Image.Image:
    """
    Create a macOS-style squircle (continuous superellipse) mask.

    Apple uses a superellipse with exponent ~5 and corner radius ~22.37%
    of the icon size. We approximate this with a high-res mask.
    """
    # Work at higher resolution for antialiasing
    scale = 4
    hi_size = size * scale
    mask = Image.new("L", (hi_size, hi_size), 0)
    draw = ImageDraw.Draw(mask)

    # Apple's squircle parameters
    # The icon grid has ~80% of the total size as the visible area
    # with ~10% padding on each side, but the mask covers the full canvas
    n = 5  # superellipse exponent (Apple uses ~5 for continuous corners)

    cx, cy = hi_size / 2, hi_size / 2
    # The squircle fills about 98% of the icon (tiny margin for antialiasing)
    r = hi_size * 0.49

    # Draw filled superellipse using scanline approach
    for y in range(hi_size):
        dy = abs(y - cy) / r
        if dy > 1:
            continue
        # Superellipse: |x/r|^n + |y/r|^n = 1
        # Solve for x: x = r * (1 - |y/r|^n)^(1/n)
        x_extent = r * (1 - dy ** n) ** (1.0 / n)
        x_start = int(cx - x_extent)
        x_end = int(cx + x_extent)
        draw.line([(x_start, y), (x_end, y)], fill=255)

    # Downscale for antialiased edges
    mask = mask.resize((size, size), Image.LANCZOS)
    return mask


def apply_squircle(source: Image.Image, size: int) -> Image.Image:
    """Resize source icon and apply the squircle mask."""
    # Resize source to target size
    resized = source.resize((size, size), Image.LANCZOS)

    # Ensure RGBA
    if resized.mode != "RGBA":
        resized = resized.convert("RGBA")

    # Create mask
    mask = make_squircle_mask(size)

    # Apply mask to alpha channel
    r, g, b, a = resized.split()
    # Composite: use minimum of existing alpha and mask
    from PIL import ImageChops
    a = ImageChops.multiply(a, mask)
    result = Image.merge("RGBA", (r, g, b, a))

    return result


def main():
    if not os.path.exists(SOURCE_ICON):
        print(f"Error: Source icon not found at {SOURCE_ICON}")
        sys.exit(1)

    # Load source
    source = Image.open(SOURCE_ICON)
    print(f"Source icon: {source.size[0]}x{source.size[1]}, mode={source.mode}")

    if source.size[0] < 1024 or source.size[1] < 1024:
        print("Warning: Source icon is smaller than 1024x1024, quality may be reduced")

    # Create iconset directory
    os.makedirs(ICONSET_DIR, exist_ok=True)

    # Generate each size with squircle mask
    for filename, size in ICON_SIZES:
        output_path = os.path.join(ICONSET_DIR, filename)
        icon = apply_squircle(source, size)
        icon.save(output_path, "PNG")
        print(f"  Generated {filename} ({size}x{size})")

    # Also save the masked 1024px version as the main icon.png
    masked_1024 = apply_squircle(source, 1024)
    masked_1024.save(SOURCE_ICON, "PNG")
    print(f"  Updated icon.png with squircle mask")

    # Build .icns using iconutil
    print(f"\nBuilding .icns with iconutil...")
    result = subprocess.run(
        ["iconutil", "-c", "icns", ICONSET_DIR, "-o", OUTPUT_ICNS],
        capture_output=True,
        text=True,
    )

    if result.returncode != 0:
        print(f"Error running iconutil: {result.stderr}")
        sys.exit(1)

    print(f"  Created {OUTPUT_ICNS}")

    # Clean up iconset directory
    import shutil
    shutil.rmtree(ICONSET_DIR)
    print(f"  Cleaned up {ICONSET_DIR}")

    print("\nDone! Rebuild the app to see the rounded icon.")


if __name__ == "__main__":
    main()
