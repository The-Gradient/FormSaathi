"""Reads scanned pages in English and Hindi with Tesseract, which runs on our own server."""

import logging
import os
from concurrent.futures import ThreadPoolExecutor
from threading import Lock

import pypdfium2 as pdfium

from app.config import Settings
from app.models.errors import UserError

# We run several pages side by side, so each one should keep to a single thread.
os.environ.setdefault("OMP_THREAD_LIMIT", "1")
import tesserocr  # noqa: E402

logger = logging.getLogger(__name__)

LANGUAGES = "eng+hin"
DPI = 300
MAX_PIXELS = 12_000_000
PAGE_TIMEOUT_MS = 60_000


def read_scans(
    document: pdfium.PdfDocument, numbers: list[int], settings: Settings
) -> dict[int, str]:
    """Returns the text of each page. A page that takes too long is an error, never a silent gap."""
    pdfium_lock = Lock()  # pdfium is not safe to use from two threads at once

    def read(share: list[int]) -> dict[int, str]:
        texts = {}
        with tesserocr.PyTessBaseAPI(path=str(settings.tessdata_dir), lang=LANGUAGES) as api:
            for number in share:
                with pdfium_lock:
                    page = document[number - 1]
                    area = page.get_width() * page.get_height() / 72**2
                    dpi = min(DPI, (MAX_PIXELS / area) ** 0.5)
                    bitmap = page.render(scale=dpi / 72, grayscale=True)
                    pixels = bytes(bitmap.buffer)
                    width, height, stride = bitmap.width, bitmap.height, bitmap.stride
                    bitmap.close()
                api.SetImageBytes(pixels, width, height, 1, stride)
                api.SetSourceResolution(round(dpi))
                if not api.Recognize(PAGE_TIMEOUT_MS):
                    raise UserError(f"Page {number} is a scan that took too long to read.")
                texts[number] = api.GetUTF8Text()
        return texts

    threads = min(settings.ocr_threads, len(numbers))
    shares = [numbers[start::threads] for start in range(threads)]
    try:
        with ThreadPoolExecutor(threads) as pool:
            results = list(pool.map(read, shares))
    except pdfium.PdfiumError:  # a damaged page, not a Tesseract problem
        raise
    except RuntimeError:
        logger.exception("Tesseract could not start. Check TESSDATA_DIR")
        raise UserError(
            "This PDF has scanned pages, which we cannot read right now. "
            "Look for a text version on the official website."
        ) from None
    return {number: text for result in results for number, text in result.items()}
