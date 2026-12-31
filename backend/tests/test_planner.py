from typing import Any

import pytest

from app.models.agent_tools import objection, parse_call
from app.models.criteria import FileRequirement, Target
from app.models.file_checks import FileFacts
from app.models.planner import WorkFile, dead_end, failing, next_step, summary
from tests.fakes import extracted

CM = {"formats": ["jpg"], "width": 3.5, "height": 4.5, "unit": "cm", "min_kb": 20, "max_kb": 50}
PX = {"formats": ["jpg"], "width": 140, "height": 60, "unit": "px", "max_kb": 20}
PDF = {"formats": ["pdf"], "max_kb": 200}


def picture(**facts: Any) -> dict[str, Any]:
    base = {"media": "image", "format": "jpg", "count": 1, "size_bytes": 900_000}
    return base | {"width": 1200, "height": 1600} | facts


def pdf(pages: int = 1, kb: int = 900) -> dict[str, Any]:
    size = kb * 1024
    return {"media": "pdf", "format": "pdf", "count": 1, "size_bytes": size, "pages": pages}


def play(kind: str, target: dict[str, Any], facts: dict[str, Any], *outcomes: Any) -> Any:
    """Runs the planner to its end. Each outcome is what a tool returned: new facts or an error."""
    file = FileRequirement(**extracted(name="X", kind=kind).model_dump(), id="f", unverified=[])
    work = WorkFile(target=Target(**target), facts=FileFacts(**facts))
    left = list(outcomes)
    while step := next_step(file, work):
        args = parse_call(step.name, step.args | {"file_id": "f"})
        assert not isinstance(args, str), args
        # The planner must follow the same rules the AI's calls are held to.
        assert objection(args, work.target, work.facts) is None
        assert left, f"unexpected step: {step}"
        outcome = left.pop(0)
        if isinstance(outcome, str):
            step.error = outcome
        else:
            work.facts = FileFacts(**outcome)
        work.attempts.append(step)
    assert not left, "stopped early"
    return file, work


def names(work: WorkFile) -> list[str]:
    return [attempt.name for attempt in work.attempts]


def test_photo_in_cm() -> None:
    result = picture(width=413, height=531, dpi=300, size_bytes=45_000)
    _, work = play("photo", CM, picture(), result)
    args = work.attempts[0].args
    assert (args["width_px"], args["height_px"], args["fit"]) == (413, 531, "cover")
    assert not failing(work)


def test_signature_is_cleaned_up_then_resized() -> None:
    _, work = play(
        "signature",
        PX,
        picture(tilt_degrees=6, blank_margin_percent=80),
        picture(tilt_degrees=0, blank_margin_percent=80),
        picture(width=600, height=200),
        picture(width=140, height=60, size_bytes=9_000),
    )
    assert names(work) == ["straighten_image", "trim_margins", "resize_image"]
    assert work.attempts[-1].args["fit"] == "contain"


def test_clean_up_that_fails_does_not_stop_the_rest() -> None:
    final = picture(width=140, height=60, size_bytes=9_000)
    _, work = play("signature", PX, picture(tilt_degrees=6), "No writing was found", final)
    assert names(work) == ["straighten_image", "resize_image"]


def test_photos_and_thumb_impressions_are_not_straightened() -> None:
    tilted = picture(tilt_degrees=6, blank_margin_percent=50)
    final = picture(width=140, height=60, size_bytes=9_000)
    assert names(play("photo", PX, tilted, final)[1]) == ["resize_image"]
    thumb = play("thumb_impression", PX, tilted, tilted, final)[1]
    assert names(thumb) == ["trim_margins", "resize_image"]


def test_a_file_that_is_already_right_is_left_alone() -> None:
    ready = picture(width=140, height=60, size_bytes=9_000, blank_margin_percent=40)
    file, work = play("signature", PX, ready)
    assert summary(file, work) == "X: no change was needed."


def test_other_dpis_are_tried_only_when_the_rules_leave_it_open() -> None:
    small = picture(width=413, height=531, dpi=300, size_bytes=9_000)
    large = picture(width=827, height=1063, dpi=600, size_bytes=45_000)
    assert play("photo", CM, picture(), small, large)[1].attempts[1].args["dpi"] == 600
    fits = picture(width=207, height=266, dpi=150, size_bytes=45_000)
    assert play("photo", CM, picture(), "Too large", fits)[1].attempts[1].args["dpi"] == 150
    _, work = play("photo", CM | {"dpi": 300}, picture(), small)
    assert "below the minimum size" in str(dead_end(work))


def test_pictures_become_one_pdf_which_is_compressed_if_needed() -> None:
    _, work = play("document", PDF, picture(count=3), pdf(3, 900), pdf(3, 150))
    assert names(work) == ["images_to_pdf", "compress_pdf"]


def test_one_page_pdf_becomes_a_picture() -> None:
    page = picture(width=2480, height=3508)
    final = picture(width=413, height=531, dpi=300, size_bytes=45_000)
    assert names(play("photo", CM, pdf(1), page, final)[1]) == ["pdf_to_image", "resize_image"]


def test_only_a_kb_limit_or_only_one_side() -> None:
    limit = {"formats": ["jpg"], "max_kb": 100}
    final = picture(size_bytes=90_000)
    assert names(play("photo", limit, picture(), final)[1]) == ["compress_image"]
    # Checks that already pass need no step, and a new format alone keeps the dimensions.
    assert names(play("photo", {"formats": ["jpg"]}, picture())[1]) == []
    _, work = play("photo", {"formats": ["jpg"]}, picture(format="png"), picture())
    assert work.attempts[0].args["width_px"] == 1200
    side = {"formats": ["jpg"], "width": 600, "unit": "px"}
    _, work = play("photo", side, picture(), picture(width=600, height=800))
    assert work.attempts[0].args["height_px"] == 800


@pytest.mark.parametrize(
    ("target", "facts", "outcomes", "text"),
    [
        (CM, picture(count=2), [], "choose only one"),
        (CM, pdf(3), [], "several pages"),
        (PDF, pdf(3), [pdf(3, 800)], "cannot be made small enough"),
        (PDF | {"min_kb": 50}, pdf(1, 10), [], "smaller than the minimum"),
        (PX, picture(), ["The smallest possible file is 30 KB."], "smallest possible"),
    ],
)
def test_impossible_files_are_explained_without_the_ai(
    target: dict[str, Any], facts: dict[str, Any], outcomes: list[Any], text: str
) -> None:
    assert text in str(dead_end(play("photo", target, facts, *outcomes)[1]))


def test_a_large_crop_is_pointed_out() -> None:
    wide = picture(width=1600, height=900)
    final = picture(width=413, height=531, dpi=300, size_bytes=45_000)
    file, work = play("photo", CM, wide, final)
    assert "About 56% was cut from the edges" in summary(file, work)
    assert "cut" not in summary(*play("photo", CM, picture(), final))
