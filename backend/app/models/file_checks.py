"""Decides in code, never with the model, whether a file meets its rules."""

from typing import Literal

from pydantic import BaseModel, Field

from app.models.criteria import UNITS_PER_INCH, Target


class FileFacts(BaseModel):
    """Measurements of a file, taken in the browser. The file itself is never sent."""

    media: Literal["image", "pdf"]
    format: Literal["jpg", "png", "pdf", "other"]
    count: int = Field(ge=1, le=30, description="More than one when several pictures were chosen")
    size_bytes: int = Field(ge=0)
    width: int | None = Field(default=None, ge=1)
    height: int | None = Field(default=None, ge=1)
    dpi: int | None = Field(default=None, ge=1)
    pages: int | None = Field(default=None, ge=1)
    tilt_degrees: float | None = Field(default=None, description="Clockwise tilt of the writing")
    blank_margin_percent: int | None = Field(default=None, ge=0, le=100)


class Check(BaseModel):
    name: Literal["format", "dimensions", "max_size", "min_size"]
    passed: bool
    required: str
    actual: str


def _number(value: float) -> str:
    return f"{value:g}"


def _side_matches(pixels: int, wanted: float, target: Target, dpi: int | None) -> bool:
    if target.unit in (None, "px"):
        return pixels == round(wanted)
    if not dpi or (target.dpi and dpi != target.dpi):
        return False
    return abs(pixels - wanted / UNITS_PER_INCH[target.unit] * dpi) <= 1


def check_file(target: Target, facts: FileFacts) -> list[Check]:
    checks: list[Check] = []
    if target.formats:
        checks.append(
            Check(
                name="format",
                passed=facts.count == 1 and facts.format in target.formats,
                required=" or ".join(f.upper() for f in target.formats),
                actual=facts.format.upper() if facts.count == 1 else f"{facts.count} pictures",
            )
        )
    if facts.media == "image" and (target.width or target.height):
        sides = [(facts.width, target.width), (facts.height, target.height)]
        unit = target.unit or "px"
        wanted = " × ".join(_number(side) if side else "any" for _, side in sides)
        actual = f"{facts.width} × {facts.height} px"
        if unit != "px" and facts.dpi:
            actual += f" at {facts.dpi} DPI"
        checks.append(
            Check(
                name="dimensions",
                passed=facts.count == 1
                and all(
                    px is not None and _side_matches(px, side, target, facts.dpi)
                    for px, side in sides
                    if side
                ),
                required=f"{wanted} {unit}" + (f" at {target.dpi} DPI" if target.dpi else ""),
                actual=actual,
            )
        )
    size = f"{facts.size_bytes / 1024:.1f} KB"
    if target.max_kb:
        checks.append(
            Check(
                name="max_size",
                passed=facts.size_bytes <= target.max_kb * 1024,
                required=f"{_number(target.max_kb)} KB or less",
                actual=size,
            )
        )
    if target.min_kb:
        checks.append(
            Check(
                name="min_size",
                passed=facts.size_bytes >= target.min_kb * 1024,
                required=f"{_number(target.min_kb)} KB or more",
                actual=size,
            )
        )
    return checks
