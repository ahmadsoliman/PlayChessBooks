# SPDX-License-Identifier: GPL-3.0-or-later
"""Safe image loading: format sniffing, size limits, EXIF orientation (PRD §13)."""

import io

import numpy as np
from numpy.typing import NDArray
from PIL import Image, ImageOps, UnidentifiedImageError

from app.pipeline.errors import PipelineError

ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP", "HEIF", "MPO"}
# Guards against decompression bombs: ~40 megapixels is far above any phone photo.
MAX_PIXELS = 40_000_000
Image.MAX_IMAGE_PIXELS = MAX_PIXELS

try:  # HEIC from iPhones, optional dependency
    from pillow_heif import register_heif_opener

    register_heif_opener()
except ImportError:  # pragma: no cover
    pass


def _open_formats() -> list[str]:
    # MPO (iPhone JPEGs with depth data) is opened by the JPEG plugin; HEIF needs pillow-heif.
    Image.init()
    return [f for f in ("JPEG", "PNG", "WEBP", "HEIF") if f in Image.OPEN]


def load_image(data: bytes) -> Image.Image:
    """Open an uploaded image by its content (not its name), applied EXIF rotation, as RGB."""
    try:
        # Only the header is read here; other formats are refused before any decoding.
        img = Image.open(io.BytesIO(data), formats=_open_formats())
        fmt = img.format
        if fmt not in ALLOWED_FORMATS:
            raise PipelineError("BAD_IMAGE", f"Unsupported image format: {fmt}.")
        img.load()
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as e:
        raise PipelineError("BAD_IMAGE", "The file is not a readable image.") from e
    # Re-create the image without metadata (EXIF, GPS) before any further use.
    rgb = ImageOps.exif_transpose(img).convert("RGB")
    clean = Image.new("RGB", rgb.size)
    clean.paste(rgb)
    return clean


def to_gray(img: Image.Image) -> NDArray[np.uint8]:
    return np.asarray(img.convert("L"), dtype=np.uint8)


def to_rgb_array(img: Image.Image) -> NDArray[np.uint8]:
    return np.asarray(img.convert("RGB"), dtype=np.uint8)
