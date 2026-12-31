"""The FormSaathi tools the agent may call. The API checks each call, then the browser runs it."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.models.criteria import UNITS_PER_INCH, Target
from app.models.file_checks import FileFacts


class ToolArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")
    file_id: str = Field(description="The id of the file to work on")


class StraightenImage(ToolArgs):
    """Turn a slightly tilted scan or signature so its writing is level.

    Use it when tilt_degrees is 0.5 or more either way. Do it before trimming or resizing. Do not use
    it on a photo of a person."""


class TrimMargins(ToolArgs):
    """Cut away blank paper around a signature, thumb impression or handwritten text.

    Use it when blank_margin_percent is 15 or more, before resizing, so the writing fills the frame.
    Do not use it on a photo of a person or a whole document page."""


class ResizeImage(ToolArgs):
    """Make one picture an exact pixel size, set its DPI and format, and keep it within a KB range.

    JPG quality is adjusted automatically to fit the KB range. Use it whenever the rules give a width or
    height. For rules in cm, mm or inches: pixels = size in inches x DPI. If the rules give no DPI, use
    200, or up to 600 when the file would be below the minimum KB."""

    width_px: int = Field(description="1 to 10000")
    height_px: int = Field(description="1 to 10000")
    dpi: int = Field(description="30 to 1200")
    fit: Literal["cover", "contain"] = Field(
        description="cover trims the edges and suits photos. contain adds white space and suits "
        "signatures, thumb impressions and documents, where nothing may be cut off"
    )
    format: Literal["jpg", "png"]
    max_kb: float | None = Field(description="null for PNG or when there is no limit")
    min_kb: float | None


class CompressImage(ToolArgs):
    """Convert one picture to JPG under a KB limit. The width and height may shrink.

    Use it only when the rules give a KB limit but no width or height."""

    max_kb: float
    min_kb: float | None


class ImagesToPdf(ToolArgs):
    """Join the chosen pictures, in order, into one PDF with a page for each."""

    page_size: Literal["a4", "fit"]


class PdfToImage(ToolArgs):
    """Turn one page of a PDF into a picture, when the rules want a picture but a PDF was given."""

    page: int
    format: Literal["jpg", "png"]


class CompressPdf(ToolArgs):
    """Bring a PDF under a KB limit. Text stays selectable when that is possible."""

    max_kb: float


TOOLS: dict[str, type[ToolArgs]] = {
    "straighten_image": StraightenImage,
    "trim_margins": TrimMargins,
    "resize_image": ResizeImage,
    "compress_image": CompressImage,
    "images_to_pdf": ImagesToPdf,
    "pdf_to_image": PdfToImage,
    "compress_pdf": CompressPdf,
}


def parse_call(name: str, raw: object) -> ToolArgs | str:
    """Returns the checked arguments, or a message telling the model what is wrong."""
    if name not in TOOLS:
        return f"There is no tool named {name}."
    try:
        return TOOLS[name].model_validate(raw)
    except ValidationError as error:
        first = error.errors()[0]
        return f"Invalid arguments: {'.'.join(map(str, first['loc']))}: {first['msg']}"


def objection(args: ToolArgs, target: Target, facts: FileFacts) -> str | None:
    """Explains why a call would break the rules the applicant confirmed, or returns None."""
    if isinstance(args, ImagesToPdf):
        if facts.media != "image":
            return "This file is already a PDF."
        if target.formats and "pdf" not in target.formats:
            return "The rules do not accept PDF for this file."
        return None
    if isinstance(args, PdfToImage):
        if facts.media != "pdf":
            return "This file is not a PDF."
        if not 1 <= args.page <= (facts.pages or 1):
            return f"This PDF has {facts.pages} pages."
        return _wrong_format(args.format, target)
    if isinstance(args, CompressPdf):
        if facts.media != "pdf":
            return "This file is not a PDF."
        return _wrong_size(args.max_kb, None, target)
    if facts.media != "image":
        return "This file is a PDF, not a picture."
    if facts.count > 1:
        return "This works on one picture. Join the pictures with images_to_pdf first."
    if isinstance(args, ResizeImage):
        return (
            _wrong_format(args.format, target)
            or _wrong_dimensions(args, target)
            or (None if args.format == "png" else _wrong_size(args.max_kb, args.min_kb, target))
        )
    if isinstance(args, CompressImage):
        if target.width or target.height:
            return "The rules give dimensions, so use resize_image, which also sets the KB range."
        return _wrong_format("jpg", target) or _wrong_size(args.max_kb, args.min_kb, target)
    return None


def _wrong_format(name: str, target: Target) -> str | None:
    if not target.formats or name in target.formats or target.formats == ["pdf"]:
        return None
    return f"The rules accept only {', '.join(target.formats)}."


def _wrong_size(max_kb: float | None, min_kb: float | None, target: Target) -> str | None:
    if max_kb is not None and not 1 <= max_kb <= 51_200:
        return "max_kb must be between 1 and 51200."
    if target.max_kb and (max_kb is None or max_kb > target.max_kb):
        return f"max_kb must be {target.max_kb:g} or less."
    if target.min_kb and max_kb is not None and max_kb <= target.min_kb:
        return f"max_kb must be more than the {target.min_kb:g} KB minimum."
    if min_kb is not None and (max_kb is None or not 0 <= min_kb < max_kb):
        return "min_kb must be smaller than max_kb."
    return None


def _wrong_dimensions(args: ResizeImage, target: Target) -> str | None:
    if not (1 <= args.width_px <= 10_000 and 1 <= args.height_px <= 10_000):
        return "Width and height must be between 1 and 10000 pixels."
    if args.width_px * args.height_px > 16_000_000:
        return "That is too many pixels. Use a lower DPI."
    if not 30 <= args.dpi <= 1200:
        return "dpi must be between 30 and 1200."
    if target.dpi and args.dpi != target.dpi:
        return f"dpi must be {target.dpi}."
    for name, pixels, side in (
        ("width_px", args.width_px, target.width),
        ("height_px", args.height_px, target.height),
    ):
        if not side:
            continue
        wanted = side
        if target.unit not in (None, "px"):
            wanted = side / UNITS_PER_INCH[target.unit] * args.dpi
        if pixels != round(wanted):
            return f"{name} must be {round(wanted)} at {args.dpi} DPI."
    return None
