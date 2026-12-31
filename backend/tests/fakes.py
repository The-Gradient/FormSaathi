"""Stand-ins for the AI and for notification PDFs. Also used by the browser tests."""

import json
from typing import Any

from pydantic import BaseModel

from app.models.criteria import Evidence, ExtractedFile, Extraction
from app.models.llm import AgentReply, ToolCall, ToolSpec, Usage

NOTIFICATION = [
    ["STATE CLERK EXAM 2027", "Applications open on 5 January 2027 and close on 4 February 2027."],
    [
        "HOW TO UPLOAD DOCUMENTS",
        "Photograph: JPG/JPEG, 3.5 cm x 4.5 cm, file size 20 KB to 50 KB, white background.",
        "Signature: JPG, 140 x 60 pixels, size not more than 20 KB, in black ink.",
        "Class 10 certificate: PDF only, not exceeding 200 KB.",
        "OBC certificate (for OBC candidates only): PDF only, not exceeding 200 KB.",
    ],
]


def make_pdf(pages: list[list[str]]) -> bytes:
    """Writes a small, valid PDF with one line of text per item."""
    objects: list[bytes] = [b"<< /Type /Catalog /Pages 2 0 R >>", b""]
    objects.append(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
    kids = []
    for lines in pages:
        escaped = [line.replace("(", r"\(").replace(")", r"\)") for line in lines]
        body = "BT /F1 11 Tf 14 TL 40 800 Td " + " ".join(f"({x}) Tj T*" for x in escaped) + " ET"
        objects.append(f"<< /Length {len(body)} >>\nstream\n{body}\nendstream".encode())
        objects.append(
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents {len(objects)} 0 R "
            "/Resources << /Font << /F1 3 0 R >> >> >>".encode()
        )
        kids.append(f"{len(objects)} 0 R")
    objects[1] = f"<< /Type /Pages /Kids [{' '.join(kids)}] /Count {len(kids)} >>".encode()
    out = b"%PDF-1.4\n"
    offsets = []
    for number, body in enumerate(objects, 1):
        offsets.append(len(out))
        out += f"{number} 0 obj\n".encode() + body + b"\nendobj\n"
    table = "".join(f"{offset:010d} 00000 n \n" for offset in offsets)
    size = len(objects) + 1
    trailer = (
        f"xref\n0 {size}\n0000000000 65535 f \n{table}trailer\n<< /Size {size} /Root 1 0 R >>\n"
    )
    return out + f"{trailer}startxref\n{len(out)}\n%%EOF".encode()


def extracted(**changes: Any) -> ExtractedFile:
    empty = dict.fromkeys(
        ("condition", "width", "height", "unit", "dpi", "min_kb", "max_kb", "instructions")
    )
    base = {"kind": "document", "necessity": "mandatory", "formats": [], "conflict": None}
    return ExtractedFile(**(empty | base | {"evidence": []} | changes))


def _quote(line: int) -> list[Evidence]:
    return [Evidence(page=2, quote=NOTIFICATION[1][line])]


EXTRACTION = Extraction(
    title="State Clerk Exam 2027",
    files=[
        extracted(
            name="Photograph",
            kind="photo",
            formats=["jpg"],
            width=3.5,
            height=4.5,
            unit="cm",
            min_kb=20,
            max_kb=50,
            instructions="White background",
            evidence=_quote(1),
        ),
        extracted(
            name="Signature",
            kind="signature",
            formats=["jpg"],
            width=140,
            height=60,
            unit="px",
            max_kb=20,
            instructions="Black ink",
            evidence=_quote(2),
        ),
        extracted(name="Class 10 certificate", formats=["pdf"], max_kb=200, evidence=_quote(3)),
        extracted(
            name="OBC certificate",
            necessity="conditional",
            condition="OBC candidates",
            formats=["pdf"],
            max_kb=200,
            evidence=_quote(4),
        ),
    ],
)


class FakeLLM:
    """Halves each picture it is given, then stops. Tests can also script its answers."""

    def __init__(self) -> None:
        self.extractions: list[Extraction | None] = []
        self.replies: list[AgentReply] = []
        self.prompts: list[str] = []
        self.histories: list[list[dict[str, Any]]] = []

    async def extract[T: BaseModel](
        self, system: str, prompt: str, schema: type[T]
    ) -> tuple[T | None, Usage]:
        self.prompts.append(prompt)
        result: Any = self.extractions.pop(0) if self.extractions else EXTRACTION
        return result, Usage(1000, 200)

    async def next_turn(
        self, system: str, history: list[dict[str, Any]], tools: list[ToolSpec]
    ) -> AgentReply:
        self.histories.append(json.loads(json.dumps(history)))
        if self.replies:
            return self.replies.pop(0)
        files = json.loads(history[0]["text"].split("\n\n", 1)[1])
        if len(history) > 1:
            return AgentReply("The AI made the picture smaller.", [], [], Usage(2000, 100))
        calls = []
        for file in files:
            args = {
                "file_id": file["file_id"],
                "width_px": file["measurements"]["width"] // 2,
                "height_px": file["measurements"]["height"] // 2,
                "dpi": 200,
                "fit": "contain",
                "format": file["rules"]["formats"][0],
                "max_kb": None,
                "min_kb": None,
            }
            calls.append(ToolCall(f"ai-{file['file_id']}", "resize_image", args))
        return AgentReply("", calls, [{"id": call.id} for call in calls], Usage(2000, 100))
