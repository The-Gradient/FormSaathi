"""Plans the usual steps for a file in code, so the AI is needed only when these are not enough."""

from typing import Any

from pydantic import BaseModel, Field

from app.models.criteria import UNITS_PER_INCH, FileRequirement, Target
from app.models.file_checks import FileFacts, check_file

MAX_PIXELS = 16_000_000
# Tried in turn when the rules give a size in cm, mm or inches but no DPI.
NORMAL_DPI, HIGH_DPI, LOW_DPI = 300, 600, 150
LARGE_CROP_PERCENT = 15


class Attempt(BaseModel):
    name: str
    args: dict[str, Any]
    error: str | None = None
    # How much of the picture a crop to the new shape removes.
    cropped_percent: int = 0


class WorkFile(BaseModel):
    target: Target
    facts: FileFacts
    attempts: list[Attempt] = Field(default_factory=list)


def failing(work: WorkFile) -> set[str]:
    return {check.name for check in check_file(work.target, work.facts) if not check.passed}


def next_step(file: FileRequirement, work: WorkFile) -> Attempt | None:
    """The next routine step, or None when there is nothing more to do or to try."""
    step = _plan(file, work)
    if step is None or any((a.name, a.args) == (step.name, step.args) for a in work.attempts):
        return None
    return step


def _plan(file: FileRequirement, work: WorkFile) -> Attempt | None:
    target, facts = work.target, work.facts
    tried = {attempt.name for attempt in work.attempts}
    problems = failing(work)
    if facts.media == "pdf":
        if "format" in problems:
            if facts.pages != 1:
                return None
            return Attempt(name="pdf_to_image", args={"page": 1, "format": _picture_format(target)})
        if "max_size" in problems and "compress_pdf" not in tried:
            return Attempt(name="compress_pdf", args={"max_kb": target.max_kb})
        return None

    if facts.count == 1 and not _already_prepared(work, problems):
        tilted = abs(facts.tilt_degrees or 0) >= 0.5
        if tilted and _is_writing(file) and "straighten_image" not in tried:
            return Attempt(name="straighten_image", args={})
        loose = (facts.blank_margin_percent or 0) >= 15
        if loose and _fills_frame(file) and "trim_margins" not in tried:
            return Attempt(name="trim_margins", args={})
    if facts.count > 1 or target.formats == ["pdf"]:
        if target.formats and "pdf" not in target.formats:
            return None
        size = "a4" if file.kind == "document" else "fit"
        return Attempt(name="images_to_pdf", args={"page_size": size})
    if not problems:
        return None
    if target.width or target.height:
        return _resize(file, work, problems)
    if "max_size" in problems and _picture_format(target) == "jpg":
        return Attempt(
            name="compress_image", args={"max_kb": target.max_kb, "min_kb": target.min_kb}
        )
    if "format" in problems:
        return _resize(file, work, problems)
    return None


def _already_prepared(work: WorkFile, problems: set[str]) -> bool:
    """A file that already has the exact size asked for loses quality if it is worked on again."""
    return not problems and bool(work.target.width or work.target.height)


def _is_writing(file: FileRequirement) -> bool:
    # A thumb impression has no lines that could show which way is level.
    return file.kind in ("signature", "declaration", "document")


def _fills_frame(file: FileRequirement) -> bool:
    return file.kind in ("signature", "declaration", "thumb_impression")


def _picture_format(target: Target) -> str:
    return "png" if "png" in target.formats and "jpg" not in target.formats else "jpg"


def _resize(file: FileRequirement, work: WorkFile, problems: set[str]) -> Attempt | None:
    target, facts = work.target, work.facts
    if not facts.width or not facts.height:
        return None
    resizes = [attempt for attempt in work.attempts if attempt.name == "resize_image"]
    dpi = target.dpi or NORMAL_DPI
    if resizes and _dpi_is_free(target):
        if resizes[-1].error:
            dpi = LOW_DPI
        elif "min_size" in problems:
            dpi = HIGH_DPI
    scale = 1.0 if target.unit in (None, "px") else dpi / UNITS_PER_INCH[target.unit]
    if target.width and target.height:
        width, height = target.width * scale, target.height * scale
    elif target.width:
        width = target.width * scale
        height = width * facts.height / facts.width
    elif target.height:
        height = target.height * scale
        width = height * facts.width / facts.height
    else:
        shrink = min(1.0, (MAX_PIXELS * 0.99 / (facts.width * facts.height)) ** 0.5)
        width, height = facts.width * shrink, facts.height * shrink
    width, height = max(1, round(width)), max(1, round(height))
    if width > 10_000 or height > 10_000 or width * height > MAX_PIXELS:
        return None
    is_photo = file.kind == "photo"
    shape = (facts.width / facts.height) / (width / height)
    picture = _picture_format(target)
    return Attempt(
        name="resize_image",
        args={
            "width_px": width,
            "height_px": height,
            "dpi": dpi,
            "fit": "cover" if is_photo else "contain",
            "format": picture,
            "max_kb": target.max_kb if picture == "jpg" else None,
            "min_kb": target.min_kb if picture == "jpg" and target.max_kb else None,
        },
        cropped_percent=round((1 - min(shape, 1 / shape)) * 100) if is_photo else 0,
    )


def _dpi_is_free(target: Target) -> bool:
    return target.dpi is None and target.unit not in (None, "px")


def dead_end(work: WorkFile) -> str | None:
    """Explains a failure that no tool can fix, so that the AI is not asked to try."""
    target, facts, problems = work.target, work.facts, failing(work)
    if not problems:
        return None
    wants_picture = bool(target.formats) and "pdf" not in target.formats
    if wants_picture and facts.count > 1:
        return "the form takes one picture, so choose only one."
    if facts.media == "pdf":
        if "format" in problems and (facts.pages or 0) > 1:
            return "the form takes a picture, but this PDF has several pages. Choose one page."
        if "min_size" in problems:
            return "this PDF is smaller than the minimum size. Scan it again at a higher quality."
        if problems == {"max_size"} and any(a.name == "compress_pdf" for a in work.attempts):
            return "this PDF cannot be made small enough. Use fewer pages or a simpler scan."
        return None
    resized = any(attempt.name == "resize_image" for attempt in work.attempts)
    if not resized or not (target.width and target.height):
        return None
    if problems == {"min_size"} and "png" not in target.formats:
        return (
            "at these dimensions, even the best quality is below the minimum size. "
            "Check the rule, or try a sharper picture."
        )
    if "max_size" in problems and work.attempts[-1].error:
        return f"these dimensions do not fit the size limit. {work.attempts[-1].error}"
    return None


def summary(file: FileRequirement, work: WorkFile) -> str:
    """One line telling the applicant what was done and what to look at."""
    steps = [_describe(attempt, work) for attempt in work.attempts if not attempt.error]
    done = ", ".join(dict.fromkeys(steps)) or "no change was needed"
    text = f"{file.name}: {done}."
    if any(a.cropped_percent >= LARGE_CROP_PERCENT and not a.error for a in work.attempts):
        percent = max(attempt.cropped_percent for attempt in work.attempts)
        text += f" About {percent}% was cut from the edges to fit the shape, so view it."
    if file.instructions:
        text += f" Check by eye: {file.instructions.rstrip('.')}."
    return text


def _describe(attempt: Attempt, work: WorkFile) -> str:
    match attempt.name:
        case "resize_image":
            return f"resized to {work.facts.width} × {work.facts.height} px"
        case "images_to_pdf":
            return "made into a PDF"
        case "pdf_to_image":
            return "turned into a picture"
        case "straighten_image":
            return "straightened"
        case "trim_margins":
            return "blank margins trimmed"
        case _:
            return "compressed"
