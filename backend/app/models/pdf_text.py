"""Reads the text of a notification PDF, page by page."""

import re
from dataclasses import dataclass

import pypdfium2 as pdfium
from pypdfium2 import raw as pdfium_raw

from app.config import Settings
from app.models.errors import UserError
from app.models.ocr import read_scans

# Words that appear near photo, signature and document rules in English and Hindi notifications.
UPLOAD_WORDS = re.compile(
    r"\bk\.?b\b|\d\s*mb\b|kilobyte|pixel|\bdpi\b|jpe?g|\bpng\b|upload|scan|photo|signature|thumb|"
    r"dimension|self[- ]attested|certificate|फोटो|हस्ताक्षर|अपलोड|स्कैन|अंगूठ|प्रमाण",
    re.IGNORECASE,
)
STRONG_WORDS = re.compile(
    r"\d\s*k\.?b\b|\d\s*mb\b|pixel|\bdpi\b|jpe?g|upload|अपलोड|केबी", re.IGNORECASE
)
MAX_CHARACTERS = 300_000
READ_WHOLE_UP_TO = 12


def check_upload(data: bytes, max_mb: int) -> None:
    if len(data) > max_mb * 1024 * 1024:
        raise UserError(f"This PDF is larger than {max_mb} MB.", 413)
    if b"%PDF-" not in data[:1024]:
        raise UserError("This is not a PDF file. Choose the official notification PDF.", 415)


@dataclass
class Notification:
    pages: list[str]
    # Page numbers read with OCR, where a digit can be misread.
    scanned: set[int]


def read_notification(data: bytes, settings: Settings) -> Notification:
    try:
        document = pdfium.PdfDocument(data)
    except pdfium.PdfiumError as error:
        if error.err_code == pdfium_raw.FPDF_ERR_PASSWORD:
            raise UserError("This PDF is password-protected. Upload a copy without one.") from None
        raise UserError("This PDF could not be opened. It may be damaged.") from None
    try:
        count = len(document)
        if count > settings.max_pdf_pages:
            raise UserError(f"This PDF has {count} pages. The limit is {settings.max_pdf_pages}.")
        pages = []
        scanned = set()
        for number, page in enumerate(document, 1):
            pages.append(page.get_textpage().get_text_bounded())
            if _is_scan(page, pages[-1]):
                scanned.add(number)
        if len(scanned) > settings.ocr_max_pages:
            raise UserError(
                f"This PDF has {len(scanned)} scanned pages. We can read up to "
                f"{settings.ocr_max_pages}. Upload only the pages about photos and documents."
            )
        if scanned:
            for number, text in read_scans(document, sorted(scanned), settings).items():
                pages[number - 1] = text
    except pdfium.PdfiumError:
        raise UserError("Some pages of this PDF could not be read. It may be damaged.") from None
    finally:
        document.close()
    if sum(len(text.strip()) for text in pages) < 40:
        raise UserError(
            "We found no readable text in this PDF. If it is a scan, it may be too faint or "
            "turned sideways. Look for a clearer copy on the official website."
        )
    return Notification(pages, scanned)


def _is_scan(page: pdfium.PdfPage, text: str) -> bool:
    """True when a page is a picture. A scan can still hold some text, such as a signing stamp."""
    length = len(text.strip())
    if length >= 200:
        return False
    page_area = page.get_width() * page.get_height()
    image_area = 0.0
    for image in page.get_objects(filter=[pdfium_raw.FPDF_PAGEOBJ_IMAGE]):
        left, bottom, right, top = image.get_bounds()
        image_area += (right - left) * (top - bottom)
    return image_area > page_area / 2 or (length < 30 and image_area > page_area / 10)


def relevant_pages(pages: list[str]) -> list[int]:
    """Page numbers worth sending to the model. Short notifications are sent whole."""
    if len(pages) <= READ_WHOLE_UP_TO and sum(map(len, pages)) <= MAX_CHARACTERS:
        return list(range(1, len(pages) + 1))
    scores = {
        number: len(UPLOAD_WORDS.findall(text)) + 5 * len(STRONG_WORDS.findall(text))
        for number, text in enumerate(pages, 1)
    }
    chosen: set[int] = set()
    used = 0
    for number in sorted(scores, key=lambda n: -scores[n]):
        if not scores[number]:
            break
        # Rules often continue on the next page.
        for page in (number, number + 1):
            if page in chosen or page > len(pages):
                continue
            if used + len(pages[page - 1]) > MAX_CHARACTERS:
                return sorted(chosen)
            chosen.add(page)
            used += len(pages[page - 1])
    return sorted(chosen)
