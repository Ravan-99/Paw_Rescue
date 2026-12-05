"""Image upload validation using file size limits and magic-byte inspection."""

from app.errors import APIError

MAX_IMAGE_BYTES = 1_048_576  # 1 MB

_JPEG_MAGIC = b"\xff\xd8\xff"
_PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
_WEBP_RIFF = b"RIFF"
_WEBP_TAG = b"WEBP"


def validate_image_bytes(image_bytes: bytes) -> str:
    """Validate image size (<= 1 MB) and magic bytes (JPEG, PNG, WebP).

    Returns the detected image format ("jpeg", "png", or "webp").
    Raises APIError with status 413 if oversized or 400 if format is invalid.
    """
    if len(image_bytes) > MAX_IMAGE_BYTES:
        raise APIError(
            code="INVALID_IMAGE",
            message=f"Image size exceeds maximum allowed {MAX_IMAGE_BYTES} bytes (1 MB).",
            status_code=413,
            details={"max_bytes": MAX_IMAGE_BYTES, "actual_bytes": len(image_bytes)},
        )

    if image_bytes.startswith(_JPEG_MAGIC):
        return "jpeg"
    if image_bytes.startswith(_PNG_MAGIC):
        return "png"
    if (
        len(image_bytes) >= 12
        and image_bytes[:4] == _WEBP_RIFF
        and image_bytes[8:12] == _WEBP_TAG
    ):
        return "webp"

    raise APIError(
        code="INVALID_IMAGE",
        message="Unsupported or invalid image format. Allowed formats: JPEG, PNG, WebP.",
        status_code=400,
    )
