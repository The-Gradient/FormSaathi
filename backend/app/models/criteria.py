"""What a notification says about each file, and the code that checks the model's reading of it."""

import re
import unicodedata
from collections.abc import Set
from typing import Literal

from pydantic import BaseModel, Field

ImageFormat = Literal["jpg", "png"]
FileFormat = Literal["jpg", "png", "pdf"]
Unit = Literal["px", "cm", "mm", "inch"]
CheckedField = Literal["width", "height", "dpi", "min_kb", "max_kb", "formats"]

UNITS_PER_INCH = {"inch": 1.0, "cm": 2.54, "mm": 25.4}


class Evidence(BaseModel):
    page: int = Field(description="Page number the quote is on")
    quote: str = Field(description="Short passage copied exactly from that page")


class ExtractedFile(BaseModel):
    """One file the applicant must upload. This is the shape the model fills in."""

    name: str = Field(description="Short name in plain English, such as Photograph")
    kind: Literal["photo", "signature", "thumb_impression", "declaration", "document"]
    necessity: Literal["mandatory", "conditional", "optional"]
    condition: str | None = Field(description="Who must upload it, when necessity is conditional")
    formats: list[FileFormat] = Field(description="Accepted formats, empty if not stated")
    width: float | None
    height: float | None
    unit: Unit | None = Field(description="Unit of width and height")
    dpi: int | None
    min_kb: float | None = Field(description="Smallest size in KB. 1 MB is 1024 KB")
    max_kb: float | None = Field(description="Largest size in KB. 1 MB is 1024 KB")
    instructions: str | None = Field(
        description="Rules a person must follow, such as white background or black ink"
    )
    conflict: str | None = Field(
        description="The different values, if the notification contradicts itself"
    )
    evidence: list[Evidence]


class Extraction(BaseModel):
    title: str | None = Field(description="Name of the exam or recruitment, if stated")
    files: list[ExtractedFile]


class FileRequirement(ExtractedFile):
    id: str
    # Values whose quote could not be confirmed by code. The page shows these as "Please verify".
    unverified: list[CheckedField]
    # The quotes come from a scanned page, so OCR may have misread a digit.
    scanned: bool = False


class Criteria(BaseModel):
    title: str | None
    files: list[FileRequirement]
    page_count: int
    pages_read: list[int]


class Target(BaseModel):
    """The rules for one file after the applicant has confirmed them."""

    formats: list[FileFormat] = Field(max_length=3)
    width: float | None = Field(default=None, gt=0, le=10_000)
    height: float | None = Field(default=None, gt=0, le=10_000)
    unit: Unit | None = None
    dpi: int | None = Field(default=None, ge=30, le=1200)
    min_kb: float | None = Field(default=None, ge=0, le=51_200)
    max_kb: float | None = Field(default=None, ge=1, le=51_200)


def _normalise(text: str) -> str:
    text = unicodedata.normalize("NFKC", text).casefold()
    text = re.sub(r"[‐-―−]", "-", text)
    return re.sub(r"\s+", "", text)


def _numbers(text: str) -> list[float]:
    text = unicodedata.normalize("NFKC", text)
    return [float(n.replace(",", "")) for n in re.findall(r"\d+(?:,\d{3})*(?:\.\d+)?", text)]


def _states_size(kb: float, quotes: str) -> bool:
    if any(abs(n - kb) < 0.01 for n in _numbers(quotes)):
        return True
    megabytes = re.findall(r"(\d+(?:\.\d+)?)\s*mb", quotes, re.IGNORECASE)
    return any(abs(float(mb) * factor - kb) < 0.5 for mb in megabytes for factor in (1000, 1024))


def verify(
    extraction: Extraction,
    pages: list[str],
    pages_read: list[int],
    scanned: Set[int] = frozenset(),
) -> Criteria:
    """Confirms every quote is on its page and every number is in a confirmed quote."""
    files = []
    for index, file in enumerate(extraction.files, 1):
        confirmed = [
            item
            for item in file.evidence
            if item.page in pages_read
            and len(_normalise(item.quote)) >= 5
            and _normalise(item.quote) in _normalise(pages[item.page - 1])
        ]
        quotes = " \n ".join(item.quote for item in confirmed)
        unverified: list[CheckedField] = []
        for field in ("width", "height", "dpi"):
            value = getattr(file, field)
            if value is not None and not any(abs(n - value) < 0.001 for n in _numbers(quotes)):
                unverified.append(field)
        for field in ("min_kb", "max_kb"):
            value = getattr(file, field)
            if value is not None and not _states_size(value, quotes):
                unverified.append(field)
        words = {"jpg": r"jpe?g", "png": r"png", "pdf": r"pdf"}
        if any(not re.search(words[f], quotes, re.IGNORECASE) for f in file.formats):
            unverified.append("formats")
        data = file.model_dump() | {"evidence": [item.model_dump() for item in confirmed]}
        files.append(
            FileRequirement(
                **data,
                id=f"file-{index}",
                unverified=unverified,
                scanned=any(item.page in scanned for item in confirmed),
            )
        )
    return Criteria(
        title=extraction.title, files=files, page_count=len(pages), pages_read=pages_read
    )
